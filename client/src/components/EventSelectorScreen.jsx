import React from 'react';
import { Settings, ArrowRight } from 'lucide-react';
export default function EventSelectorScreen({
  events = [],
  onSelectEvent = () => {},
  onOpenAdmin = () => {}
}) {
  const hasEvents = Array.isArray(events) && events.length > 0;

  return (
    <div className="h-full min-h-[100dvh] w-full overflow-y-auto bg-slate-50 text-slate-900 select-none">
      <div className="mx-auto flex w-full max-w-3xl flex-col px-5 py-6 sm:px-8 sm:py-10">
        <button
          type="button"
          onClick={onOpenAdmin}
          aria-label="Pengaturan Admin"
          className="mb-8 flex items-center gap-2 self-end rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-slate-900 touch-manipulation cursor-pointer"
        >
          <Settings className="h-4 w-4" />
          <span>Pengaturan Admin</span>
        </button>

        <h1 className="text-4xl font-extrabold tracking-tight sm:text-6xl">Pilih Event</h1>
        <p className="mt-3 text-base text-slate-600 sm:text-lg">
          Silakan pilih acara yang sedang berlangsung untuk memulai Photobooth.
        </p>

        {!hasEvents ? (
          <div className="mt-10 rounded-2xl border border-slate-300 bg-white p-6">
            <h2 className="text-xl font-bold">Belum ada acara aktif</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Buka Pengaturan Admin untuk menambahkan atau mengaktifkan acara.
            </p>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="mt-5 rounded-xl bg-rose-600 px-5 py-3 text-sm font-bold text-white hover:bg-rose-700 touch-manipulation cursor-pointer"
            >
              Buka Pengaturan Admin
            </button>
          </div>
        ) : (
          <ul className="mt-10 space-y-3">
            {events.map((event) => {
              const eventDate = event?.config?.eventDate || event?.eventDate || 'Tanggal tidak diset';
              const theme = event?.config?.theme || 'general';
              const status = event?.status || 'ACTIVE';

              return (
                <li key={event.id || event.slug}>
                  <button
                    type="button"
                    onClick={() => onSelectEvent(event)}
                    className="group flex w-full flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition-colors hover:border-rose-600 sm:flex-row sm:items-center sm:justify-between sm:p-6 touch-manipulation cursor-pointer"
                  >
                    <span className="min-w-0">
                      <span className="block font-display text-2xl font-bold leading-tight">{event.name}</span>
                      <span className="mt-1 block text-sm text-slate-600">{eventDate}</span>
                      <span className="mt-1 block text-xs text-slate-500">Tema {theme} · {status}</span>
                    </span>
                    <span className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-bold text-white group-hover:bg-rose-700">
                      Masuk ke Booth
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
