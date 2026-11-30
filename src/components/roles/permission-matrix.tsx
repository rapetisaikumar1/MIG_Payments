"use client";

import { Lock } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ALL_ACTIONS,
  IMPLIED_PERMISSIONS,
  normalizePermissions,
  PERMISSION_MODULES,
  type Action,
} from "@/lib/permissions";
import { cn } from "cn";

const ACTION_INFO = new Map(
  PERMISSION_MODULES.flatMap((module) =>
    module.actions.map((info) => [info.action, { ...info, moduleKey: module.key, moduleLabel: module.label }] as const),
  ),
);

/** Adds implied permissions and sorts in catalog order (same as the server's normalizePermissions). */
export function closePermissions(actions: Iterable<Action>): Action[] {
  return normalizePermissions([...actions]);
}

/** Checked actions that need `action` (directly), e.g. consultant:view <- consultant:edit. */
function requiredBy(action: Action, selected: ReadonlySet<Action>): Action[] {
  return [...selected].filter((other) => other !== action && (IMPLIED_PERMISSIONS[other] ?? []).includes(action));
}

function describeRequirers(action: Action, requirers: Action[]): string {
  const moduleKey = ACTION_INFO.get(action)?.moduleKey;
  const names = requirers.map((other) => {
    const info = ACTION_INFO.get(other);
    if (!info) return other;
    return info.moduleKey === moduleKey ? info.label : `${info.moduleLabel}: ${info.label}`;
  });
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

/**
 * The role editor's permission grid. `value` is always a closed set (implied permissions
 * included). Implied permissions are locked while something needs them; permissions the
 * signed-in user lacks are disabled (`grantable`).
 */
export function PermissionMatrix({
  value,
  onChange,
  grantable,
  readOnly = false,
  allLocked = false,
}: {
  value: readonly Action[];
  onChange?: (next: Action[]) => void;
  /** Actions the signed-in user may grant; "all" for a Super Admin. */
  grantable: readonly Action[] | "all";
  readOnly?: boolean;
  /** Super Admin role: everything checked and locked. */
  allLocked?: boolean;
}) {
  const selected = new Set<Action>(allLocked ? ALL_ACTIONS : value);
  const canGrant = (action: Action) => grantable === "all" || grantable.includes(action);
  const disabledAll = readOnly || allLocked || !onChange;

  function toggle(action: Action, checked: boolean) {
    if (!onChange) return;
    if (checked) onChange(closePermissions([...selected, action]));
    else onChange(closePermissions([...selected].filter((item) => item !== action)));
  }

  function toggleModule(actions: Action[], on: boolean) {
    if (!onChange) return;
    const changeable = actions.filter(canGrant);
    if (on) onChange(closePermissions([...selected, ...changeable]));
    // Removing then re-closing keeps anything another module still needs.
    else onChange(closePermissions([...selected].filter((item) => !changeable.includes(item))));
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {PERMISSION_MODULES.map((module) => {
        const actions = module.actions.map((info) => info.action);
        const onCount = actions.filter((action) => selected.has(action)).length;
        const allOn = onCount === actions.length;
        const someOn = onCount > 0 && !allOn;
        const anyGrantable = actions.some(canGrant);
        const moduleDisabled = disabledAll || !anyGrantable;
        const headingId = `perm-module-${module.key}`;
        return (
          <section
            key={module.key}
            aria-labelledby={headingId}
            className="min-w-0 overflow-hidden rounded-lg border border-border bg-card shadow-xs"
          >
            <header className="flex items-start justify-between gap-3 border-b border-border bg-muted/40 px-4 py-2.5">
              <div className="min-w-0">
                <h3 id={headingId} className="text-sm font-semibold text-foreground">
                  {module.label}
                </h3>
                {module.description ? <p className="mt-0.5 text-xs text-muted-foreground">{module.description}</p> : null}
              </div>
              <label
                className={cn(
                  "flex shrink-0 items-center gap-2 pt-0.5 text-xs text-muted-foreground",
                  moduleDisabled ? "cursor-not-allowed" : "cursor-pointer",
                )}
              >
                <span className="tabular">
                  {onCount}/{actions.length}
                </span>
                <Checkbox
                  checked={allOn}
                  indeterminate={someOn}
                  disabled={moduleDisabled}
                  onCheckedChange={() => toggleModule(actions, !allOn)}
                  aria-label={`Select all ${module.label} permissions`}
                />
              </label>
            </header>
            <ul className="divide-y divide-border">
              {module.actions.map((info) => {
                const checked = selected.has(info.action);
                const requirers = checked && !allLocked ? requiredBy(info.action, selected) : [];
                const locked = requirers.length > 0;
                const lacking = !canGrant(info.action) && !allLocked;
                const disabled = disabledAll || locked || (lacking && !checked);
                const hint = allLocked
                  ? null
                  : locked
                    ? `Required by ${describeRequirers(info.action, requirers)}`
                    : lacking && !readOnly
                      ? "You don't have this permission, so you can't grant it"
                      : null;
                return (
                  <li key={info.action}>
                    <label
                      className={cn(
                        "flex items-start gap-3 px-4 py-2.5 transition-colors",
                        disabled ? "cursor-default" : "cursor-pointer hover:bg-muted/40",
                      )}
                    >
                      <Checkbox
                        checked={checked}
                        disabled={disabled}
                        onCheckedChange={(next) => toggle(info.action, Boolean(next))}
                        className="mt-0.5"
                      />
                      <span className="grid min-w-0 gap-0.5">
                        <span
                          className={cn(
                            "text-[13px] font-medium",
                            lacking && !checked && !readOnly ? "text-muted-foreground" : "text-foreground",
                          )}
                        >
                          {info.label}
                        </span>
                        <span className="text-xs text-muted-foreground">{info.description}</span>
                        {hint ? (
                          <span
                            className={cn(
                              "mt-0.5 inline-flex items-center gap-1 text-xs",
                              locked ? "text-primary" : "text-subtle-foreground",
                            )}
                          >
                            <Lock className="size-3 shrink-0" aria-hidden />
                            {hint}
                          </span>
                        ) : null}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
