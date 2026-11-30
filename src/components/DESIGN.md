# MiG Payments design system

Calm, data-dense, Stripe/Xero-like. Inter everywhere, slate neutrals, one indigo primary,
semantic colours only where they mean something. No gradients, no serif, no oversized UI.

## Tokens (`src/app/globals.css`)

Use the Tailwind classes, never raw hex or `stone/amber/rose-*` palettes.

| Purpose | Classes |
| --- | --- |
| App background / text | `bg-background`, `text-foreground` |
| Surfaces | `bg-card` (white), `bg-muted` (slate-100, table headers, wells) |
| Secondary text | `text-muted-foreground` (body-secondary), `text-subtle-foreground` (placeholders, tertiary) |
| Lines | `border-border` (cards, dividers), `border-input` (controls) |
| Primary | `bg-primary text-primary-foreground`, soft: `bg-primary-soft text-primary` |
| Success (paid, confirmed) | `text-success`, `bg-success-soft`, `ring-success/20`, solid `bg-success` |
| Warning (partially paid) | `text-warning`, `bg-warning-soft`, `ring-warning/25` |
| Danger (overdue, rejected, errors) | `text-danger`, `bg-danger-soft`, `ring-danger/20` (`destructive` = same colour) |
| Info (pending, neutral notices) | `text-info`, `bg-info-soft` |
| Violet (awaiting verification) | `text-violet`, `bg-violet-soft`, `ring-violet/20` |
| Neutral (waived/closed) | `text-neutral`, `bg-neutral-soft` |

Opacity modifiers work on every token: `bg-success/10`, `border-danger/30`.

- **Radius**: `rounded-md` (6px) for controls/buttons, `rounded-lg` (8px) for cards, popovers,
  dialogs, alerts. `rounded-full` only for badges, avatars, dots. Avoid `rounded-xl/2xl`.
- **Shadow**: `shadow-xs` on cards, `shadow-md` on popovers/menus, `shadow-lg` on dialogs. Nothing heavier.
- **Spacing** (4px grid): page sections `mt-8`; card padding `p-4` (dense) / `p-5`; stacks `gap-3`/`gap-4`;
  form fields `gap-4` between fields, `gap-1.5` label→control.
- **Type scale**: page title `text-2xl font-semibold` (via PageHeader); section title `text-base font-semibold`
  (SectionHeader); card title `text-[15px] font-semibold`; body `text-sm`; secondary `text-[13px]`; meta `text-xs`.
  Don't uppercase-track labels. `.font-display` still exists (now Inter semibold) — prefer the components.
- **Numbers**: money and counts get `tabular` (the `<Money>` component already does). Right-align numeric
  table columns: `className="text-right tabular"` on both TableHead and TableCell.
- **Controls**: 36px tall (`h-9`) by default; `size="sm"` = 32px for toolbars/table rows. Focus ring is
  `ring-3 ring-ring/20–25` + `border-ring`, built into every control.

## Layout

The app shell (`app-shell.tsx`) supplies the sidebar and a `max-w-[1400px]` padded `<main>`.
Pages render: `PageHeader` → optional `Alert` → `StatGrid` → sections (`SectionHeader` + `DataTableShell`/`Card`).

## Components

### Page structure
- `PageHeader({ eyebrow?, title, description?, actions?, className? })` — `@/components/page-header`.
  Eyebrow = small muted line (date or "Consultants / Jane Doe"). Actions: one primary `Button`, others `outline`.
- `SectionHeader({ title, description?, actions?, className? })` — same file; for in-page section headings
  (e.g. "Needs attention" with a "Full missed report" link: `<Link className="text-sm font-medium text-primary hover:underline">`).

### KPIs
- `StatCard({ label, value, hint?, tone?, icon?, trend?, href?, className? })` — `@/components/stat-card`.
  `value` may be a node (`<Money/>`). `tone`: `default | success | warning | danger | info | violet`
  (tints the icon chip; `danger`/`warning` also colour the value — use when the count is non-zero).
  `trend: { value: "+12%", direction: "up" | "down" | "flat", good?: boolean }`.
- `StatGrid` — wraps a row of StatCards (1 → 2 → 4 columns).

### Tables
- `DataTableShell({ title?, description?, actions?, toolbar?, footer?, children, className? })` —
  `@/components/data-table-shell`. Bordered card; children scroll horizontally inside it (no page overflow at 375px).
- Put `Table/TableHeader/TableRow/TableHead/TableBody/TableCell` (`@/components/ui/table`) inside it. Header is
  muted, 36px, `text-xs` muted labels (not uppercase); cells `px-3 py-2.5`, first/last cells get `px-4` automatically.
  Secondary line in a cell: `<p className="text-xs text-muted-foreground">`.
- Toolbar: `<form method="get" className={toolbarClasses}>` (or `<DataTableToolbar>`) with
  `SearchInput` (search icon input, all `<input>` props) + `NativeSelect` filters + `Button size="sm"`/default.
- Empty table: render `<EmptyState bare … />` as the shell's children instead of the table.

### Empty, loading, error
- `EmptyState({ icon?, title, description?, action?, bare?, className? })` — `@/components/empty-state`.
  Standalone = dashed card; `bare` inside another card/shell. Icon = a lucide component (`icon={Inbox}`).
- `Skeleton` (`@/components/ui/skeleton`) for custom loaders. `(app)/loading.tsx` and `(app)/error.tsx` exist.

### Badges & status
- `StatusBadge({ status })` — instalment state: Paid (green), Pending (grey, blue dot), Partially paid (amber),
  Overdue (red, internal `MISSED`), Waived/Closed (slate).
- `VerificationBadge({ status, verifier?, verifiedAt?, reason? })` — Awaiting verification (violet),
  Confirmed (green), Rejected (red). `VERIFICATION_LABELS` exported from the same file.
- Generic: `<Badge variant="success|warning|danger|info|violet|neutral|primary|secondary|outline" dot>`.
  Use `dot` for states; plain for counts/tags. Never hand-roll `bg-amber-100 ring-…` pills.

### Notices
- `Alert({ variant: default|info|success|warning|danger|violet })` + `AlertTitle`, `AlertDescription`,
  `AlertAction` — `@/components/ui/alert`. First child may be a lucide icon (auto-coloured).
  e.g. pending verification: `<Alert variant="violet"><ClipboardCheck/><AlertDescription>2 payments … <Link>Open the queue</Link></AlertDescription></Alert>`.

### Forms
- `FormField({ label, htmlFor?, hint?, error?, optional?, children })` — `@/components/form-field`.
- Controls: `Input`, `Textarea`, `NativeSelect` (plain `<select>`; `className` = wrapper width,
  `selectClassName` = element), `Select*` (Base UI listbox), `Checkbox`, `Switch`, `Label`.
  All share `controlClasses` from `ui/input` if you must style a raw element.
- Layout: single column `grid gap-4`, two-up `grid gap-4 sm:grid-cols-2`. Form actions right-aligned in a
  footer row: `flex justify-end gap-2 border-t pt-4` (or `DialogFooter` / `CardFooter`).
- Inline error block: `rounded-md border border-danger/20 bg-danger-soft px-3 py-2.5 text-[13px] text-danger` with
  `role="alert"` (see `login-form.tsx`).

### Buttons
`Button` variants: `default` (primary, one per view), `outline` (secondary actions), `ghost` (icon/tertiary),
`secondary`, `destructive` (solid red, confirm-destroy), `destructive-outline` (red text, e.g. "Reject"),
`success` (solid green, e.g. "Confirm payment"), `link`. Sizes: `default` 36px, `sm` 32px, `lg` 40px, `xs`,
`icon`, `icon-sm`, `icon-xs`, `icon-lg`. For links styled as buttons: `className={buttonVariants({ variant })}` —
don't add `h-10` overrides.

### Overlays
`Dialog` (max-w-md default, `DialogFooter` is a muted bottom bar), `Sheet`, `Popover`, `DropdownMenu`
(+ `DropdownMenuLinkItem render={<Link href=… />}` for navigation items), `Tabs` (`variant="line"` for
page-level tabs, default = segmented control). Toasts: `toast.success/error(...)` from `sonner` — already styled.

### Misc
`Avatar`, `AvatarFallback`, `initialsOf(name)` (`ui/avatar`); `Separator`.
