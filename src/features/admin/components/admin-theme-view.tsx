"use client";

import { useMemo, useState } from "react";
import { evaluateContrast } from "@/lib/theme/contrast";
import { deriveActionText } from "@/lib/theme/derive-action-text";
import { DEFAULT_ACTION_TEXT } from "@/lib/theme/emission";
import {
  THEME_COLOR_KEYS,
  THEME_DEFAULTS,
  type FontKey,
  type ThemeColorKey,
  type ThemeDefinition,
} from "@/lib/theme/tokens";
import { normalizeHex, validateThemeDraft } from "@/lib/theme/validation";
import {
  listSiteThemeVersionsAction,
  publishSiteThemeAction,
  readSiteThemeAction,
  resetSiteThemeAction,
  restoreSiteThemeAction,
} from "../actions/theme";
import { ADMIN_CTA_CLASS, ADMIN_PAGE_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { AdminThemeConfirmDialog } from "./admin-theme-confirm-dialog";
import {
  themeActionErrorLine,
  type AdminThemeReadState,
  type AdminThemeVersionRecord,
} from "./admin-theme-data";
import { AdminThemeEditor } from "./admin-theme-editor";
import { AdminThemeHistory } from "./admin-theme-history";
import { AdminThemePreview } from "./admin-theme-preview";

export type AdminThemeViewProps = {
  initialState: AdminThemeReadState;
  initialVersions: readonly AdminThemeVersionRecord[];
};

type CurrentThemeState = {
  theme: ThemeDefinition;
  source: "custom" | "default";
  version: number;
  isActive: boolean;
};

type DraftState = {
  colors: Record<ThemeColorKey, string>;
  fontKey: FontKey;
};

type ConfirmRequest =
  | { kind: "restore"; version: number }
  | { kind: "reset" };

type Feedback = { tone: "ok" | "error"; text: string };

function fromReadState(state: AdminThemeReadState): CurrentThemeState {
  return {
    theme: state.theme ?? THEME_DEFAULTS,
    source: state.source,
    version: state.version,
    isActive: state.isActive,
  };
}

function draftFromTheme(theme: ThemeDefinition): DraftState {
  return { colors: { ...theme.colors }, fontKey: theme.fontKey };
}

function sameTheme(a: ThemeDefinition, b: ThemeDefinition): boolean {
  if (a.fontKey !== b.fontKey) return false;
  return THEME_COLOR_KEYS.every((key) => a.colors[key] === b.colors[key]);
}

export function AdminThemeView({ initialState, initialVersions }: AdminThemeViewProps) {
  const [current, setCurrent] = useState<CurrentThemeState>(() =>
    fromReadState(initialState),
  );
  const [draft, setDraft] = useState<DraftState>(() =>
    draftFromTheme(fromReadState(initialState).theme),
  );
  const [versions, setVersions] = useState<readonly AdminThemeVersionRecord[]>(
    () => [...initialVersions].sort((a, b) => b.version - a.version),
  );
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const validation = useMemo(
    () => validateThemeDraft({ colors: draft.colors, fontKey: draft.fontKey }),
    [draft],
  );
  const previewTheme = validation.theme ?? current.theme;
  const contrastActionText =
    validation.theme !== null
      ? validation.actionText
      : deriveActionText(current.theme.colors);
  const contrast = useMemo(
    () => evaluateContrast(previewTheme.colors, contrastActionText),
    [previewTheme, contrastActionText],
  );
  const previewActionText = contrastActionText ?? DEFAULT_ACTION_TEXT;
  const editorActionText =
    validation.theme !== null
      ? validation.actionText
      : deriveActionText(current.theme.colors);
  const dirty =
    validation.theme === null || !sameTheme(current.theme, validation.theme);
  const canPublish =
    !pending &&
    validation.ok &&
    validation.theme !== null &&
    validation.actionText !== null &&
    dirty;
  const publishBlockReason = pending
    ? "Guardando cambios…"
    : validation.theme === null
      ? "Corregí los valores inválidos antes de publicar."
      : validation.actionText === null || !contrast.ok
        ? "Hay pares de contraste por debajo del umbral."
        : !dirty
          ? "No hay cambios respecto de lo publicado."
          : null;
  const previousVersion =
    versions.find((version) => version.version < current.version) ?? null;
  async function refreshState(syncDraft: boolean): Promise<Feedback | null> {
    const [readResult, listResult] = await Promise.all([
      readSiteThemeAction({}),
      listSiteThemeVersionsAction({ limit: 50 }),
    ]);
    if (!readResult.ok) {
      return {
        tone: "error",
        text: `No se pudo refrescar el tema (${themeActionErrorLine(readResult.error)}).`,
      };
    }
    const next = fromReadState(readResult.data);
    setCurrent(next);
    if (syncDraft) setDraft(draftFromTheme(next.theme));
    if (!listResult.ok) {
      return {
        tone: "error",
        text: `No se pudo refrescar el historial (${themeActionErrorLine(listResult.error)}).`,
      };
    }
    setVersions(
      [...listResult.data.versions].sort((a, b) => b.version - a.version),
    );
    return null;
  }
  async function handlePublish() {
    if (
      !canPublish ||
      validation.theme === null ||
      validation.actionText === null
    ) {
      return;
    }
    setPending(true);
    setFeedback(null);
    try {
      const result = await publishSiteThemeAction({
        expectedVersion: current.version,
        theme: validation.theme,
      });
      if (result.ok) {
        const refresh = await refreshState(true);
        setFeedback(
          refresh ?? {
            tone: "ok",
            text: `Tema publicado como v${result.data.version}.`,
          },
        );
      } else if (result.error.code === "THEME_CONFLICT") {
        const refresh = await refreshState(false);
        setFeedback({
          tone: "error",
          text: `Otra persona publicó una versión más reciente. Revisá tu borrador y volvé a publicar. ${themeActionErrorLine(result.error)}${refresh ? ` · ${refresh.text}` : ""}`,
        });
      } else {
        setFeedback({ tone: "error", text: themeActionErrorLine(result.error) });
      }
    } catch {
      setFeedback({
        tone: "error",
        text: "No se pudo publicar el tema. Reintentá la operación.",
      });
    } finally {
      setPending(false);
    }
  }
  async function handleRestore(version: number) {
    setPending(true);
    setFeedback(null);
    try {
      const result = await restoreSiteThemeAction({
        expectedVersion: current.version,
        version,
      });
      setConfirm(null);
      if (result.ok) {
        const refresh = await refreshState(true);
        setFeedback(
          refresh ?? {
            tone: "ok",
            text: `Versión v${result.data.version} publicada desde v${version}.`,
          },
        );
      } else if (result.error.code === "THEME_CONFLICT") {
        const refresh = await refreshState(false);
        setFeedback({
          tone: "error",
          text: `Otra persona publicó una versión más reciente. Revisá el historial y volvé a intentar. ${themeActionErrorLine(result.error)}${refresh ? ` · ${refresh.text}` : ""}`,
        });
      } else {
        setFeedback({ tone: "error", text: themeActionErrorLine(result.error) });
      }
    } catch {
      setConfirm(null);
      setFeedback({
        tone: "error",
        text: "No se pudo restaurar la versión. Reintentá la operación.",
      });
    } finally {
      setPending(false);
    }
  }
  async function handleReset() {
    setPending(true);
    setFeedback(null);
    try {
      const result = await resetSiteThemeAction({ expectedVersion: current.version });
      setConfirm(null);
      if (result.ok) {
        const refresh = await refreshState(true);
        setFeedback(
          refresh ?? {
            tone: "ok",
            text: result.data.noop
              ? "El tema ya estaba en los valores predeterminados."
              : `Tema restablecido a los valores predeterminados (v${result.data.version}).`,
          },
        );
      } else if (result.error.code === "THEME_CONFLICT") {
        const refresh = await refreshState(false);
        setFeedback({
          tone: "error",
          text: `Otra persona publicó una versión más reciente. Revisá el historial y volvé a intentar. ${themeActionErrorLine(result.error)}${refresh ? ` · ${refresh.text}` : ""}`,
        });
      } else {
        setFeedback({ tone: "error", text: themeActionErrorLine(result.error) });
      }
    } catch {
      setConfirm(null);
      setFeedback({
        tone: "error",
        text: "No se pudo restablecer el tema. Reintentá la operación.",
      });
    } finally {
      setPending(false);
    }
  }
  const confirmCopy =
    confirm?.kind === "restore"
      ? {
          title: `Restaurar versión v${confirm.version}`,
          description: `Se publicará una versión nueva con los colores y la fuente de v${confirm.version}. El historial anterior no se borra.`,
          confirmLabel: `Restaurar v${confirm.version}`,
        }
      : {
          title: "Restablecer al tema predeterminado",
          description:
            "Se publicará una versión nueva con la paleta y la fuente predeterminadas (Sora). El historial anterior se conserva.",
          confirmLabel: "Restablecer",
        };

  return (
    <main data-testid="admin-tema" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Tema del sitio
        </h1>
        <p className="text-sm leading-relaxed text-muted">
          Editá la paleta y la tipografía del sitio. La vista previa es acotada y no modifica
          el sitio real hasta publicar.
        </p>
        <p className="text-xs leading-relaxed text-muted">
          Vigente: v{current.version} ·{" "}
          {current.source === "custom"
            ? "Personalizada"
            : current.isActive
              ? "Predeterminada"
              : "Valores predeterminados (inactivo)"}
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={ADMIN_CTA_CLASS}
          disabled={!canPublish}
          onClick={() => void handlePublish()}
        >
          {pending ? "Guardando…" : "Publicar tema"}
        </button>
        {previousVersion ? (
          <button
            type="button"
            className={ADMIN_CTA_CLASS}
            disabled={pending}
            onClick={() =>
              setConfirm({ kind: "restore", version: previousVersion.version })
            }
          >
            Restaurar versión anterior (v{previousVersion.version})
          </button>
        ) : null}
        <button
          type="button"
          className={ADMIN_SECONDARY_CTA_CLASS}
          disabled={pending}
          onClick={() => setConfirm({ kind: "reset" })}
        >
          Restablecer al predeterminado
        </button>
      </div>

      <p aria-live="polite" className="text-xs leading-relaxed text-muted">
        {publishBlockReason ?? "Listo para publicar."}
      </p>

      <div aria-live="polite" className="empty:hidden">
        {feedback?.tone === "ok" ? (
          <p className="rounded-xl border border-success/40 bg-success/10 px-3 py-2.5 text-sm text-success">
            {feedback.text}
          </p>
        ) : null}
      </div>
      <div role={feedback?.tone === "error" ? "alert" : undefined} className="empty:hidden">
        {feedback?.tone === "error" ? (
          <p className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-danger">
            {feedback.text}
          </p>
        ) : null}
      </div>

      <div className="grid min-w-0 gap-6 lg:grid-cols-2">
        <div className="min-w-0 rounded-xl bg-surface p-4 sm:p-5">
          <AdminThemeEditor
            colors={draft.colors}
            fontKey={draft.fontKey}
            failures={validation.failures}
            actionText={editorActionText}
            pending={pending}
            onChangeColor={(key, value) =>
              setDraft((prev) => ({
                ...prev,
                colors: { ...prev.colors, [key]: value },
              }))
            }
            onChangeFont={(key) =>
              setDraft((prev) => ({ ...prev, fontKey: key }))
            }
          />
        </div>
        <div className="min-w-0">
          <AdminThemePreview
            theme={previewTheme}
            actionText={previewActionText}
            contrast={contrast}
          />
        </div>
      </div>

      <AdminThemeHistory
        versions={versions}
        currentVersion={current.version}
        pending={pending}
        onRequestRestore={(version) => setConfirm({ kind: "restore", version })}
      />

      <AdminThemeConfirmDialog
        open={confirm !== null}
        title={confirmCopy.title}
        description={confirmCopy.description}
        confirmLabel={confirmCopy.confirmLabel}
        pending={pending}
        onCancel={() => {
          if (!pending) setConfirm(null);
        }}
        onConfirm={() => {
          if (confirm?.kind === "restore") void handleRestore(confirm.version);
          else if (confirm?.kind === "reset") void handleReset();
        }}
      />
    </main>
  );
}
