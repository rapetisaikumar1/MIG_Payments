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
    <div className="divide-y divide-border rounded-lg border border-border bg-card">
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
            className="grid min-w-0 gap-3 px-4 py-3.5 md:grid-cols-[220px_minmax(0,1fr)] md:gap-8"
          >
            <header className="min-w-0">
              <div className="flex items-center gap-2.5">
                <label className={cn("inline-flex", moduleDisabled ? "cursor-not-allowed" : "cursor-pointer")}>
                  <Checkbox
                    checked={allOn}
                    indeterminate={someOn}
                    disabled={moduleDisabled}
                    onCheckedChange={() => toggleModule(actions, !allOn)}
                    aria-label={`Select all ${module.label} permissions`}
                  />
                </label>
                <h3 id={headingId} className="text-[13px] leading-5 font-semibold text-foreground">
                  {module.label}
                </h3>
                <span className="ml-auto text-xs text-muted-foreground tabular md:ml-0">
                  {onCount}/{actions.length}
                </span>
              </div>
              {module.description ? <p className="mt-0.5 pl-6.5 text-xs text-muted-foreground">{module.description}</p> : null}
            </header>
            <ul className="grid gap-x-8 gap-y-2.5 pl-6.5 sm:grid-cols-2 md:pl-0">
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
                  <li key={info.action} className="min-w-0">
                    <label className={cn("flex items-start gap-2.5", disabled ? "cursor-default" : "cursor-pointer")}>
                      <Checkbox
                        checked={checked}
                        disabled={disabled}
                        onCheckedChange={(next) => toggle(info.action, Boolean(next))}
                        className="mt-0.5"
                      />
                      <span className="grid min-w-0">
                        <span
                          className={cn(
                            "text-[13px] leading-5 font-medium",
                            lacking && !checked && !readOnly ? "text-muted-foreground" : "text-foreground",
                          )}
                        >
                          {info.label}
                        </span>
                        <span className="text-xs leading-4 text-muted-foreground">{info.description}</span>
                        {hint ? (
                          <span className="mt-1 inline-flex items-center gap-1 text-xs leading-4 text-muted-foreground">
                            <Lock className="size-3 shrink-0 text-subtle-foreground" aria-hidden />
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
