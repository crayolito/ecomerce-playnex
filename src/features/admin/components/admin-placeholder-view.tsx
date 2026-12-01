import { ADMIN_PAGE_CLASS } from "../lib/admin-ui";
import { AdminEmptyIcon } from "./admin-nav-icons";

type AdminPlaceholderViewProps = {
  title: string;
  body: string;
  testId: string;
};

/** Vista vacía para secciones del sidebar sin feature todavía. */
export function AdminPlaceholderView({
  title,
  body,
  testId,
}: AdminPlaceholderViewProps) {
  return (
    <main data-testid={testId} className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          {title}
        </h1>
      </header>
      <div
        role="status"
        className="flex flex-col items-center justify-center rounded-xl bg-surface px-5 py-12 text-center shadow-elevate-sm"
      >
        <div className="flex h-20 w-20 items-center justify-center text-muted">
          <AdminEmptyIcon className="h-8 w-8" />
        </div>
        <p className="mt-3 text-base font-semibold text-text">Próximamente</p>
        <p className="mt-1.5 max-w-md text-sm text-muted">{body}</p>
      </div>
    </main>
  );
}
