"use client";

/** Vista previa aislada: sandbox="" sin HTML inline ni permisos allow-* (AC-PG-19). */
export function AdminContentPagePreview({ src }: { src: string }) {
  return (
    <iframe
      sandbox=""
      title="Vista previa"
      referrerPolicy="no-referrer"
      src={src}
      className="h-[70vh] w-full rounded-xl border border-surface bg-bg"
    />
  );
}
