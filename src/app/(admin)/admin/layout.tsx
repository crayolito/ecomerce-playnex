export default function AdminLayout({
  children,
}: LayoutProps<"/admin">) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-bg text-text">
      <div className="flex flex-1 flex-col bg-surface">{children}</div>
    </div>
  );
}
