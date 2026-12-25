/**
 * Browser Native Print Helper (window.print)
 * Renders only the target print job image(s) into a dedicated #photobooth-print-root
 * container directly under document.body, waits for all images to load/decode,
 * hides all application UI via @media print CSS, invokes window.print(),
 * and cleans up once printing completes.
 */

export const PRINT_ROOT_ID = 'photobooth-print-root';
export const PRINTING_BODY_CLASS = 'photobooth-printing';

/**
 * Expand print jobs [{ url, copies, label? }] into a flat array of sheet descriptors.
 */
export function expandPrintJobSheets(printJobs = []) {
  if (!Array.isArray(printJobs)) return [];
  const sheets = [];
  for (const job of printJobs) {
    if (!job || !job.url) continue;
    const copies = Math.min(Math.max(1, Number(job.copies) || 1), 10);
    for (let c = 0; c < copies; c++) {
      sheets.push({
        url: job.url,
        label: job.label || `Foto Cetak ${sheets.length + 1}`
      });
    }
  }
  return sheets;
}

/**
 * Wait for an <img> element to load & decode (with timeout fallback so print never hangs).
 */
export function waitForImageReady(img, timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (!img) {
      resolve();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (typeof img.removeEventListener === 'function') {
        img.removeEventListener('load', onLoad);
        img.removeEventListener('error', onError);
      }
      resolve();
    };

    const onLoad = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
    };

    const onError = () => finish();

    const timer = setTimeout(finish, timeoutMs);

    if (img.complete) {
      if (img.naturalWidth > 0 && typeof img.decode === 'function') {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
      return;
    }

    if (typeof img.addEventListener === 'function') {
      img.addEventListener('load', onLoad, { once: true });
      img.addEventListener('error', onError, { once: true });
    } else {
      finish();
    }
  });
}

/**
 * Remove any active print root container and body printing class.
 */
export function cleanupBrowserPrintRoot() {
  if (typeof document === 'undefined') return;
  const existing = typeof document.getElementById === 'function'
    ? document.getElementById(PRINT_ROOT_ID)
    : null;
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }
  if (document.body && document.body.classList) {
    document.body.classList.remove(PRINTING_BODY_CLASS);
  }
}

/**
 * Populate #photobooth-print-root with sheet images and wait until they are ready to print.
 */
export async function prepareBrowserPrintSheets(printJobs = [], options = {}) {
  const { timeoutMs = 5000 } = options;

  const sheets = expandPrintJobSheets(printJobs);
  if (sheets.length === 0) {
    return { ready: false, sheetCount: 0 };
  }

  if (
    typeof document === 'undefined' ||
    !document.body ||
    typeof document.createElement !== 'function'
  ) {
    return { ready: true, sheetCount: sheets.length };
  }

  cleanupBrowserPrintRoot();

  const printRoot = document.createElement('div');
  printRoot.id = PRINT_ROOT_ID;
  printRoot.setAttribute('aria-hidden', 'true');

  const imagePromises = sheets.map((sheet, idx) => {
    const sheetEl = document.createElement('div');
    sheetEl.className = 'photobooth-print-sheet';

    const imgEl = document.createElement('img');
    imgEl.className = 'photobooth-print-image';
    imgEl.alt = sheet.label || `Foto Cetak ${idx + 1}`;
    imgEl.decoding = 'sync';
    imgEl.loading = 'eager';
    imgEl.src = sheet.url;

    sheetEl.appendChild(imgEl);
    printRoot.appendChild(sheetEl);

    return waitForImageReady(imgEl, timeoutMs);
  });

  document.body.appendChild(printRoot);
  await Promise.all(imagePromises);

  return { ready: true, sheetCount: sheets.length };
}

/**
 * Yield briefly so React state updates (e.g. closing PrintProgressModal) paint before window.print().
 */
function waitForNextPaint(delayMs = 120) {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setTimeout(resolve, delayMs);
        });
      });
    } else {
      setTimeout(resolve, delayMs);
    }
  });
}

/**
 * Execute native browser print dialog for the given printJobs.
 *
 * @param {Array<{url: string, copies?: number, label?: string}>} printJobs
 * @param {Object} [options]
 * @param {Function} [options.onBeforeOpenDialog] - Invoked after images preload and before window.print()
 * @param {Function} [options.isCancelled] - Returns true if user cancelled while preparing
 * @param {number} [options.dialogDelayMs=120] - Delay after onBeforeOpenDialog so modals finish closing
 * @param {number} [options.timeoutMs=5000] - Per-image load timeout in ms
 * @returns {Promise<boolean>} true if window.print() was triggered
 */
export async function printWithBrowserDialog(printJobs = [], options = {}) {
  const {
    onBeforeOpenDialog,
    isCancelled,
    dialogDelayMs = 120,
    timeoutMs = 5000
  } = options;

  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    return false;
  }

  // Fallback for minimal non-DOM test environments that only mock window.print()
  if (
    typeof document === 'undefined' ||
    !document.body ||
    typeof document.createElement !== 'function'
  ) {
    if (typeof onBeforeOpenDialog === 'function') {
      onBeforeOpenDialog();
    }
    window.print();
    return true;
  }

  const prep = await prepareBrowserPrintSheets(printJobs, { timeoutMs });
  if (!prep.ready) {
    cleanupBrowserPrintRoot();
    return false;
  }

  if (typeof isCancelled === 'function' && isCancelled()) {
    cleanupBrowserPrintRoot();
    return false;
  }

  if (typeof onBeforeOpenDialog === 'function') {
    onBeforeOpenDialog();
  }

  await waitForNextPaint(dialogDelayMs);

  if (typeof isCancelled === 'function' && isCancelled()) {
    cleanupBrowserPrintRoot();
    return false;
  }

  if (document.body.classList) {
    document.body.classList.add(PRINTING_BODY_CLASS);
  }

  const handleAfterPrint = () => {
    cleanupBrowserPrintRoot();
  };

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('afterprint', handleAfterPrint, { once: true });
  }

  try {
    window.print();
  } finally {
    if (typeof window.addEventListener !== 'function') {
      cleanupBrowserPrintRoot();
    }
  }

  return true;
}
