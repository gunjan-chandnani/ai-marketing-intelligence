import { AlertCircle, BadgeCheck, FileText, Lightbulb, Loader2, X } from "lucide-react";
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { Evidence, EvidenceType, Strength, Verdict } from "@ami/shared";

const cx = (...classes: (string | false | undefined)[]) => classes.filter(Boolean).join(" ");

export function Button({
  variant = "primary",
  busy,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; busy?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || busy}
      className={cx(
        "inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
        variant === "primary" && "bg-accent text-accent-ink hover:brightness-110",
        variant === "secondary" && "border border-line bg-surface hover:bg-subtle",
        variant === "ghost" && "text-muted hover:bg-subtle hover:text-ink",
        variant === "danger" && "border border-line text-bad hover:bg-bad-soft",
        className,
      )}
    >
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-5", className)}>
      {(title || actions) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

type Tone = "neutral" | "accent" | "good" | "warn" | "bad" | "hypo";
const TONES: Record<Tone, string> = {
  neutral: "bg-subtle text-muted",
  accent: "bg-accent-soft text-accent",
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  hypo: "bg-hypo-soft text-hypo",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium", TONES[tone])}>
      {children}
    </span>
  );
}

const EVIDENCE: Record<EvidenceType, { label: string; tone: Tone; icon: typeof BadgeCheck }> = {
  measured: { label: "Measured", tone: "good", icon: BadgeCheck },
  sourced: { label: "Sourced", tone: "accent", icon: FileText },
  hypothesis: { label: "Hypothesis", tone: "hypo", icon: Lightbulb },
};

/** Each kind differs by icon and word, never by colour alone. */
export function EvidenceTag({ type }: { type: EvidenceType }) {
  const { label, tone, icon: Icon } = EVIDENCE[type];
  return (
    <Badge tone={tone}>
      <Icon className="size-3" aria-hidden />
      {label}
    </Badge>
  );
}

export function EvidenceList({ items }: { items: Evidence[] }) {
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.ref} className="flex flex-col items-start gap-1 text-sm sm:flex-row sm:gap-3">
          <span className="w-28 shrink-0">
            <EvidenceTag type={item.type} />
          </span>
          <span className="min-w-0">
            {item.statement}
            {item.type === "sourced" && (
              <span className="text-muted"> ({[item.statedBy, item.statedOn].filter(Boolean).join(", ")})</span>
            )}
            {item.url && (
              <a href={item.url} target="_blank" rel="noreferrer noopener" className="ml-1 text-accent underline">
                Open source
              </a>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export const StrengthBadge = ({ strength }: { strength: Strength }) => (
  <Badge tone={strength === "strong" ? "good" : strength === "moderate" ? "warn" : "neutral"}>
    {strength[0]!.toUpperCase() + strength.slice(1)} evidence
  </Badge>
);

export const VERDICTS: Record<Verdict, { label: string; tone: Tone }> = {
  met: { label: "Target met", tone: "good" },
  partly_met: { label: "Partly met", tone: "warn" },
  not_met: { label: "Not met", tone: "bad" },
  inconclusive: { label: "Inconclusive", tone: "neutral" },
};

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-muted">
      <Loader2 className="size-4 animate-spin" aria-hidden />
      {label}…
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

/** The native dialog handles focus trapping and the Escape key. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-auto max-h-[90dvh] w-[min(34rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-5 text-ink shadow-xl backdrop:bg-black/50"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <h2 className="font-semibold">{title}</h2>
        <Button variant="ghost" className="-m-2 !p-2" onClick={onClose} aria-label="Close">
          <X className="size-4" />
        </Button>
      </div>
      {children}
    </dialog>
  );
}

/** Placeholder blocks that hold the layout steady while data loads. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse rounded-lg bg-subtle", className)} />;
}

export const GeneratedBy = ({ by }: { by: "ai" | "rules" | "sample" }) => (
  <Badge tone={by === "ai" ? "accent" : "neutral"}>
    {by === "ai" ? "Written by Claude" : by === "rules" ? "Rule-based" : "Sample, hand-written"}
  </Badge>
);

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: readonly { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx(
            "-mb-px cursor-pointer whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium",
            value === t.id ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
