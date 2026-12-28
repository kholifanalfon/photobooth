import React from 'react';
import { motion } from 'framer-motion';

export default function SplashScreen() {
  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      role="status"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-rose-700 text-white select-none"
    >
      <h1 className="text-5xl sm:text-7xl font-extrabold tracking-tight">Photobooth</h1>
      <p className="text-sm text-white/80">Menyiapkan booth offline-ready…</p>
    </motion.div>
  );
}
