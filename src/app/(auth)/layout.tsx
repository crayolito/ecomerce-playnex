/**
 * Layout del route group (auth): sin StoreHeader / StoreFooter del shop.
 */
export default function AuthLayoutShell({
  children,
}: LayoutProps<"/">) {
  return (
    <div className="min-h-dvh bg-bg text-text">{children}</div>
  );
}
