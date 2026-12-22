"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { toast } from "@/components/toast";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { ERROR_HTTP_STATUS, defaultTitleForCode } from "@/lib/errors/codes";
import {
  addFraudBlockedDomainAction,
  addFraudBlockedIpAction,
  listFraudBlockedListsAction,
  removeFraudBlockedDomainAction,
  removeFraudBlockedIpAction,
} from "../actions/antifraud-actions";
import {
  ADMIN_CTA_CLASS,
  ADMIN_DANGER_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
  ADMIN_SUBGROUP_CLASS,
} from "../lib/admin-ui";
import { ConfigAlert, ConfigField, ConfigGroup } from "./admin-config-cards";

export type BlockedListItem = {
  id: string;
  reason: string | null;
  createdAt: string;
  createdBy: string | null;
};

export type BlockedIpItem = BlockedListItem & { ip: string };
export type BlockedDomainItem = BlockedListItem & { domain: string };

export type BlockedListsInitial = {
  ips: BlockedIpItem[];
  domains: BlockedDomainItem[];
};

type BlockedKind = "ip" | "domain";
type BlockedListError = ActionErrorShape["error"];

/** Tope de lectura de las listas bloqueadas en el backend actual. */
const BLOCKED_LIST_LIMIT = 100;

function blockedListFieldMessage(
  fields: Record<string, string[]> | undefined,
  kind: BlockedKind,
): string | null {
  if (!fields) return null;
  if (kind === "ip" && fields.ip) {
    return "IP inválida. Ingresá una IPv4 o IPv6, por ejemplo 203.0.113.10.";
  }
  if (kind === "domain" && fields.domain) {
    return "Dominio inválido. Ingresá solo el dominio, por ejemplo mailinator.com.";
  }
  if (fields.reason) return "El motivo no puede superar los 300 caracteres.";
  return null;
}

/**
 * Mensaje legible por `code`/`fields`; nunca el `code` crudo. El `correlationId`
 * solo se muestra en fallos inesperados o 5xx (error-contract → cliente).
 */
export function blockedListErrorMessage(
  error: BlockedListError,
  kind?: BlockedKind,
): string {
  const fieldMessage = kind
    ? blockedListFieldMessage(error.fields, kind)
    : null;
  if (fieldMessage) return fieldMessage;

  switch (error.code) {
    case "CATALOG_CONFLICT":
      if (kind === "domain") return "Ese dominio ya está en la lista.";
      if (kind === "ip") return "Esa IP ya está en la lista.";
      return "La entrada ya existe en la lista.";
    case "FRAUD_LIST_ENTRY_NOT_FOUND":
      return "La entrada ya no estaba en la lista; recargá la página.";
    case "FORBIDDEN":
      return "No tenés permiso para cambiar estas listas.";
    case "UNAUTHENTICATED":
      return "Tu sesión venció; volvé a iniciar sesión.";
    case "RATE_LIMITED":
      return "Hiciste demasiados cambios seguidos; esperá un momento y reintentá.";
    case "VALIDATION_FAILED":
      return "Revisá los datos ingresados.";
    default: {
      const title = defaultTitleForCode(error.code);
      const status = ERROR_HTTP_STATUS[error.code];
      return status === undefined || status >= 500
        ? `${title} · ref. ${error.correlationId}`
        : title;
    }
  }
}

/** Fecha determinística (UTC, primer día del timestamp de Postgres) sin desfase de hidratación. */
function formatListDate(createdAt: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(createdAt) ? createdAt.slice(0, 10) : createdAt;
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}.`;
}

type AdminFraudBlockedListsProps = {
  initial: BlockedListsInitial | null;
  initialLoadError?: ActionErrorShape["error"] | null;
};

/**
 * Listas de bloqueo de Antifraude (IPs y dominios desechables). Consume las
 * actions admin existentes: authz, rate limit, validación e `audit_log` siguen
 * viviendo en el servidor. La lectura inicial llega del Server Component.
 */
export function AdminFraudBlockedLists({
  initial,
  initialLoadError = null,
}: AdminFraudBlockedListsProps) {
  const baseId = useId();
  const [ips, setIps] = useState<BlockedIpItem[]>(initial?.ips ?? []);
  const [domains, setDomains] = useState<BlockedDomainItem[]>(initial?.domains ?? []);
  const [hasSnapshot, setHasSnapshot] = useState(initial !== null);
  const [loadError, setLoadError] = useState<string | null>(
    initialLoadError ? blockedListErrorMessage(initialLoadError) : null,
  );
  const [ipsDraft, setIpsDraft] = useState({ value: "", reason: "" });
  const [domainDraft, setDomainDraft] = useState({ value: "", reason: "" });
  const [ipsError, setIpsError] = useState<string | null>(null);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [ipsPending, startIps] = useTransition();
  const [domainsPending, startDomains] = useTransition();
  const [loadPending, startLoad] = useTransition();

  const handleAddIp = (event: FormEvent) => {
    event.preventDefault();
    if (ipsPending || loadPending) return;
    const ip = ipsDraft.value.trim();
    const reason = ipsDraft.reason.trim();
    if (ip === "") {
      setIpsError("Ingresá la IP que querés bloquear.");
      return;
    }
    startIps(async () => {
      const result = await addFraudBlockedIpAction({
        ip,
        reason: reason === "" ? null : reason,
      });
      if (!result.ok) {
        setIpsError(blockedListErrorMessage(result.error, "ip"));
        return;
      }
      setIps((prev) => [result.data, ...prev]);
      setIpsDraft({ value: "", reason: "" });
      setIpsError(null);
      setHasSnapshot(true);
      toast.success("IP agregada a la lista de bloqueo");
    });
  };

  const handleRemoveIp = (ip: string) => {
    if (ipsPending || loadPending) return;
    startIps(async () => {
      const result = await removeFraudBlockedIpAction({ ip });
      if (!result.ok) {
        setIpsError(blockedListErrorMessage(result.error, "ip"));
        return;
      }
      setIps((prev) => prev.filter((row) => row.ip !== ip));
      setIpsError(null);
      toast.success("IP quitada de la lista de bloqueo");
    });
  };

  const handleAddDomain = (event: FormEvent) => {
    event.preventDefault();
    if (domainsPending || loadPending) return;
    const domain = domainDraft.value.trim();
    const reason = domainDraft.reason.trim();
    if (domain === "") {
      setDomainError("Ingresá el dominio que querés bloquear.");
      return;
    }
    startDomains(async () => {
      const result = await addFraudBlockedDomainAction({
        domain,
        reason: reason === "" ? null : reason,
      });
      if (!result.ok) {
        setDomainError(blockedListErrorMessage(result.error, "domain"));
        return;
      }
      setDomains((prev) => [result.data, ...prev]);
      setDomainDraft({ value: "", reason: "" });
      setDomainError(null);
      setHasSnapshot(true);
      toast.success("Dominio agregado a la lista de bloqueo");
    });
  };

  const handleRemoveDomain = (domain: string) => {
    if (domainsPending || loadPending) return;
    startDomains(async () => {
      const result = await removeFraudBlockedDomainAction({ domain });
      if (!result.ok) {
        setDomainError(blockedListErrorMessage(result.error, "domain"));
        return;
      }
      setDomains((prev) => prev.filter((row) => row.domain !== domain));
      setDomainError(null);
      toast.success("Dominio quitado de la lista de bloqueo");
    });
  };

  const handleReload = () => {
    if (loadPending) return;
    startLoad(async () => {
      const result = await listFraudBlockedListsAction();
      if (!result.ok) {
        setLoadError(blockedListErrorMessage(result.error));
        return;
      }
      setIps(result.data.ips);
      setDomains(result.data.domains);
      setLoadError(null);
      setHasSnapshot(true);
    });
  };

  const loadAlert = loadError && hasSnapshot === false ? (
    <div className="flex flex-col gap-3">
      <ConfigAlert tone="error">{loadError}</ConfigAlert>
      <button
        type="button"
        onClick={handleReload}
        disabled={loadPending}
        className={`${ADMIN_SECONDARY_CTA_CLASS} w-fit`}
      >
        {loadPending ? "Reintentando..." : "Reintentar"}
      </button>
    </div>
  ) : null;

  const ipsHelpId = `${baseId}-ip-help`;
  const ipReasonHelpId = `${baseId}-ip-reason-help`;
  const domainHelpId = `${baseId}-domain-help`;
  const domainReasonHelpId = `${baseId}-domain-reason-help`;

  return (
    <>
      <ConfigGroup
        title="IPs bloqueadas"
        description="IPs rechazadas en registro, inicio de sesión y checkout cuando el interruptor «Bloquear IPs de la lista» está activado; un pedido pagado desde una IP de esta lista queda retenido igual."
      >
        <form onSubmit={handleAddIp} className="space-y-3" aria-busy={ipsPending}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ConfigField
              id={`${baseId}-ip`}
              label="IP a bloquear"
              help="IPv4 o IPv6, por ejemplo 203.0.113.10 o 2001:db8::1."
              helpId={ipsHelpId}
            >
              <input
                id={`${baseId}-ip`}
                type="text"
                inputMode="text"
                autoComplete="off"
                placeholder="203.0.113.10"
                value={ipsDraft.value}
                aria-describedby={ipsHelpId}
                onChange={(event) =>
                  setIpsDraft((prev) => ({ ...prev, value: event.target.value }))
                }
                className={`${ADMIN_INPUT_CLASS} tabular-nums`}
              />
            </ConfigField>
            <ConfigField
              id={`${baseId}-ip-reason`}
              label="Motivo (opcional)"
              help="Se guarda en la auditoría; máximo 300 caracteres."
              helpId={ipReasonHelpId}
            >
              <input
                id={`${baseId}-ip-reason`}
                type="text"
                maxLength={300}
                placeholder="Ej.: fraude confirmado"
                value={ipsDraft.reason}
                aria-describedby={ipReasonHelpId}
                onChange={(event) =>
                  setIpsDraft((prev) => ({ ...prev, reason: event.target.value }))
                }
                className={ADMIN_INPUT_CLASS}
              />
            </ConfigField>
          </div>
          <button
            type="submit"
            className={`${ADMIN_CTA_CLASS} w-fit`}
            disabled={ipsPending || loadPending}
          >
            Agregar IP
          </button>
        </form>

        {ipsError ? <ConfigAlert tone="error">{ipsError}</ConfigAlert> : null}

        {loadAlert}

        {hasSnapshot ? (
          <>
            <p className="text-xs tabular-nums text-muted" aria-live="polite">
              {ips.length === 0
                ? "No hay IPs bloqueadas todavía."
                : `${countLabel(ips.length, "IP bloqueada", "IPs bloqueadas")}${
                    ips.length >= BLOCKED_LIST_LIMIT
                      ? " Se muestran las últimas 100 entradas."
                      : ""
                  }`}
            </p>
            {ips.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {ips.map((row) => (
                  <li
                    key={row.id}
                    className={`${ADMIN_SUBGROUP_CLASS} sm:flex-row sm:items-center sm:justify-between`}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="break-all text-sm font-medium tabular-nums text-text">
                        {row.ip}
                      </p>
                      {row.reason ? (
                        <p className="text-xs leading-relaxed text-muted">{row.reason}</p>
                      ) : null}
                      <p className="text-xs tabular-nums text-muted">
                        Agregada: {formatListDate(row.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveIp(row.ip)}
                      disabled={ipsPending || loadPending}
                      className={`${ADMIN_DANGER_CTA_CLASS} w-fit shrink-0`}
                    >
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </ConfigGroup>

      <ConfigGroup
        title="Dominios de email desechables"
        description="Dominios rechazados en el registro y en el checkout de invitado cuando el interruptor «Bloquear emails desechables de la lista» está activado; un pedido pagado con ese dominio queda retenido igual."
      >
        <form onSubmit={handleAddDomain} className="space-y-3" aria-busy={domainsPending}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ConfigField
              id={`${baseId}-domain`}
              label="Dominio a bloquear"
              help="Solo el dominio, sin @ ni ruta, por ejemplo mailinator.com."
              helpId={domainHelpId}
            >
              <input
                id={`${baseId}-domain`}
                type="text"
                inputMode="text"
                autoComplete="off"
                placeholder="mailinator.com"
                value={domainDraft.value}
                aria-describedby={domainHelpId}
                onChange={(event) =>
                  setDomainDraft((prev) => ({ ...prev, value: event.target.value }))
                }
                className={ADMIN_INPUT_CLASS}
              />
            </ConfigField>
            <ConfigField
              id={`${baseId}-domain-reason`}
              label="Motivo (opcional)"
              help="Se guarda en la auditoría; máximo 300 caracteres."
              helpId={domainReasonHelpId}
            >
              <input
                id={`${baseId}-domain-reason`}
                type="text"
                maxLength={300}
                placeholder="Ej.: email temporal"
                value={domainDraft.reason}
                aria-describedby={domainReasonHelpId}
                onChange={(event) =>
                  setDomainDraft((prev) => ({ ...prev, reason: event.target.value }))
                }
                className={ADMIN_INPUT_CLASS}
              />
            </ConfigField>
          </div>
          <button
            type="submit"
            className={`${ADMIN_CTA_CLASS} w-fit`}
            disabled={domainsPending || loadPending}
          >
            Agregar dominio
          </button>
        </form>

        {domainError ? <ConfigAlert tone="error">{domainError}</ConfigAlert> : null}

        {hasSnapshot ? (
          <>
            <p className="text-xs tabular-nums text-muted" aria-live="polite">
              {domains.length === 0
                ? "No hay dominios bloqueados todavía."
                : `${countLabel(domains.length, "dominio bloqueado", "dominios bloqueados")}${
                    domains.length >= BLOCKED_LIST_LIMIT
                      ? " Se muestran las últimas 100 entradas."
                      : ""
                  }`}
            </p>
            {domains.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {domains.map((row) => (
                  <li
                    key={row.id}
                    className={`${ADMIN_SUBGROUP_CLASS} sm:flex-row sm:items-center sm:justify-between`}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="break-all text-sm font-medium text-text">
                        {row.domain}
                      </p>
                      {row.reason ? (
                        <p className="text-xs leading-relaxed text-muted">{row.reason}</p>
                      ) : null}
                      <p className="text-xs tabular-nums text-muted">
                        Agregado: {formatListDate(row.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveDomain(row.domain)}
                      disabled={domainsPending || loadPending}
                      className={`${ADMIN_DANGER_CTA_CLASS} w-fit shrink-0`}
                    >
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </ConfigGroup>
    </>
  );
}
