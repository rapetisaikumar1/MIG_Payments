# MiG Payments design system

An internal finance tool. Reference points: Linear, Stripe Dashboard, Zoho Books.
**Quiet, flat, dense, exact.** Content is the interface; chrome is hairlines and whitespace.
This file is authoritative: if a page disagrees with it, change the page.

---

## 1. Principles

1. **Flat.** Surfaces are separated by 1px hairlines, not shadows. Only overlays (menus, popovers, dialogs, toasts) cast a shadow.
2. **One accent.** Indigo (`primary`) is for the primary action, links, active/selected state and focus. Nothing decorative is indigo.
3. **Colour means status.** Green/amber/red/violet/blue appear only on status badges, alerts and numbers that need attention.
4. **Dense but readable.** 14px body, 13px tables/meta, 32px controls, ~40px table rows, 24px page padding.
5. **Structure with headings and dividers, not boxes.** A page is a header, an optional summary strip, then sections. A section is a `SectionHeader` + one bordered container (table, key-value list) — never a card around a card.
6. **No decoration.** No icon chips, no eyebrows, no gradients/glows, no pill badges with dots, no big empty-state illustrations, no oversized titles.

---

## 2. Tokens (`src/app/globals.css`)

Always use the Tailwind token classes. Never raw hex, never `slate-*/gray-*/amber-*/rose-*` palette classes.

### Colour

| Token | Value | Use |
| --- | --- | --- |
| `bg-background` | `#fbfbfc` | Page canvas |
| `bg-card` / `bg-popover` | `#fff` | Containers, tables, overlays |
| `bg-muted` | `#f5f6f7` | Table header row, wells, row hover, dialog footer |
| `bg-secondary` / `bg-accent` | `#f1f2f4` | Quiet fills, menu highlight |
| `text-foreground` | `#18191c` | Ink: all primary text and numbers |
| `text-muted-foreground` | `#5d6573` (5.9:1) | Meta, labels, column headers, descriptions |
| `text-subtle-foreground` | `#868e9c` (3.3:1) | Placeholders, separators (`/`, `·`), icons only. **Never meaningful text.** |
| `border-border` | `#e5e7eb` | Every hairline (containers, dividers, rows) |
| `border-input` | `#d9dce1` | Control borders |
| `primary` | `#4a54c9` | Primary button, links, focus ring, active tab underline, checkbox |
| `primary-soft` | `#eef0fb` | Selected row, `Badge variant="primary"` |
| `success` / `-soft` | `#17703f` / `#e5f4ea` | Paid, Confirmed, Active |
| `warning` / `-soft` | `#8f4a06` / `#fcf0d9` | Partially paid, Must change password |
| `danger` / `-soft` | `#b42330` / `#fcebec` | Overdue, Rejected, errors (`destructive` = same) |
| `info` / `-soft` | `#1e5eb8` / `#e7effc` | Informational alerts only |
| `violet` / `-soft` | `#6a3dc0` / `#efe9fc` | Awaiting verification |
| `neutral` / `-soft` | `#4b5363` / `#eef0f2` | Pending, Inactive, Archived, avatars |
| `sidebar` / `sidebar-accent` | `#f6f6f7` / `#e9eaed` | Sidebar rail / active nav item |

Every `X` text colour is ≥ 5.3:1 on its `X-soft` fill and on white (WCAG AA).
Opacity modifiers work on all tokens (`bg-success/10`, `border-danger/30`).

### Radius
| Class | px | Use |
| --- | --- | --- |
| `rounded-sm` | 4 | Badges, checkboxes, menu items, skeleton bars |
| `rounded-md` | 6 | Buttons, inputs, selects, alerts |
| `rounded-lg` | 8 | Containers (table shell, summary strip, Card), popovers, menus, dialogs |
| `rounded-xl`+ | 8 (capped) | Don't use |
| `rounded-full` | — | Avatars and tiny count pills only |

### Shadow
`shadow-xs` is intentionally **empty** (legacy card shadows render flat). `shadow-sm` = switch thumb only.
`shadow-md` = popovers, menus, select lists, toasts. `shadow-lg` = dialogs, sheets. Nothing else.

### Type scale (Inter; body 14px/20px)

| Role | Classes |
| --- | --- |
| Page title (h1, via `PageHeader`) | `text-xl leading-7 font-semibold tracking-[-0.012em]` (20px) |
| Section title (h2, via `SectionHeader`) | `text-sm leading-6 font-semibold` (14px) |
| Dialog / sheet title | `text-[15px] leading-6 font-semibold` |
| Body | `text-sm` (14px) — default on `<body>` |
| Dense: table cells, descriptions, alerts, menu items, buttons | `text-[13px] leading-5` |
| Labels (form) | `text-[13px] font-medium` (`<Label>`) |
| Meta / column headers / helper / badge | `text-xs` (12px), `font-medium` for headers & badges |
| KPI value (summary strip) | `text-xl font-semibold tabular` |

Rules: no uppercase-tracked labels; no `text-2xl`+ anywhere in the app; `font-semibold` for titles/values only,
`font-medium` for names/labels, regular for everything else.

**Numbers:** add `tabular` to money, dates, times and counts (the `<Money>` component already does).
Do **not** put `tabular`/`tabular-nums` on a whole table or on text blocks — Inter's `tnum` also widens hyphens
(`sec-test-admin` → `sec - test - admin`). Right-align numeric columns: `className="text-right tabular"` on both `TableHead` and `TableCell`.

### Spacing (4px grid)
- App `<main>`: `px-4 pt-4` phones, `px-6 pt-6` ≥ sm, `pb-10`, max-width 1360px.
- Page header → first block: 20px (`PageHeader` has `mb-5`).
- Between sections: `mt-8` (32px). Inside a section: heading → content 10px (built in); toolbar → table 12px (built in).
- Container padding: `px-4 py-3` (cells, rows, list items). Card `p-4`.
- Forms: `grid gap-4` between fields; label → control 6px (built into `FormField`).

### Control heights
| Size | Height | Use |
| --- | --- | --- |
| `default` | 32px (36px on phones) | All buttons, inputs, selects, toolbars, forms |
| `sm` | 28px | Inline row actions inside tables ("Update", "Save"), dense headers |
| `xs` | 24px | Rare: chips inside cells |
| `lg` | 36px | Login/auth submit only |

Don't override heights with `h-9/h-10` on buttons or inputs. Mix sizes in one row never.

---

## 3. Components

### Page structure
- **`PageHeader({ eyebrow?, title, meta?, description?, actions?, className? })`** — `@/components/page-header`
  - `eyebrow`: **only** a `<Breadcrumbs>` trail on nested pages. Don't pass category words ("Administration", "Profiles", "Ledger", "Review", "Mirror", "History", "Quick update") or dates.
  - `title`: short noun ("Consultants", "Amelia Chen"). A trailing `Badge` is fine (currency, "System").
  - `meta` (new): inline facts under the title — e.g. "1 user holds this role · Last changed 2h ago". 13px muted, wraps.
  - `description`: one short sentence, **only when it tells the user something they can't see** (most pages: omit).
  - `actions`: ≤ 3 buttons; one `default` (primary), others `outline`/`ghost`. Primary is right-most.
- **`SectionHeader({ title, description?, actions?, className? })`** — same file. Section title 14px/600 (actions stay beside
  the title/description on phones whenever ≥ 12rem is left for the text, otherwise they wrap below); actions are
  `Button variant="outline"` or a text link `className="text-[13px] font-medium text-primary hover:underline"`.
- **`Breadcrumbs({ items })`** — `@/components/breadcrumbs`. Parent links muted, current page muted text.

### Summary strip (KPIs)
- **`StatGrid({ columns?, size?, className? })` + `StatCard({ label, value, hint?, tone?, trend?, href?, icon? })`** — `@/components/stat-card`.
- Renders one bordered container split into equal cells by hairlines (2 per row on phones — an odd last cell spans the row; all in one row ≥ sm; 5–6 wrap).
  Column count is derived from the number of children; `columns` overrides. Old `grid-cols-*` classes in `className`
  are ignored; other classes (e.g. `mb-6`) apply to the container.
- `StatCard` cell: label 12px muted / value 20px semibold tabular / hint 12px muted.
  `tone="danger" | "warning"` colours the value — use only when the number is non-zero. Other tones render neutral.
  `icon` is accepted but **not rendered** (remove it from call sites when touching them). `href` makes the cell a link.
- `size="sm"` (15px values, tighter cells) for a strip nested inside another container, e.g. plan totals inside a
  plan block: `<StatGrid size="sm" className="rounded-none border-0 border-b">`. Never shrink values with one-off classes.
- Max 4–5 cells. Prefer one strip per page. Don't put a strip inside a card.

### Tables
- **`DataTableShell({ title?, description?, actions?, toolbar?, footer?, children })`** — `@/components/data-table-shell`.
  `title/description/actions` render as a section heading **above** the box; `toolbar` renders above the box;
  `children` (the `<Table>`) and `footer` live inside one hairline container. Don't also wrap it in a Card, and don't put
  a `SectionHeader` directly above a shell that has a `title` (use one or the other).
- `Table*` primitives (`@/components/ui/table`): header row 32px, `bg-muted`, 12px/500 muted labels; body rows min 40px,
  13px; first/last cells get 16px side padding. Second line in a cell: `<div className="text-xs text-muted-foreground">`.
- Record names in cells link to their page: `font-medium text-foreground hover:underline` (ink, never indigo on hover).
  Indigo text links are for navigation actions only ("View all", "Full audit log", "Export CSV").
- Empty table: `<EmptyState bare title="No consultants match" description="…" />` as the shell's children.
- Footer: counts ("7 consultants"), pagination, "View all" link (`text-primary`).
- **Phones (< md): no sideways-scrolling tables for primary lists.** Render a stacked `<ul className="divide-y divide-border md:hidden">`
  (name + secondary line left, key amount right, badges on the next line, row action on the right) and give the
  `<Table className="max-md:hidden">`. Used by Overview, Consultants, Consultant plans, Reports, Audit, Users, user activity.
- **Wide editable rows** (This month, Verification) switch layout with a *container query* on the list
  (`@container` + `@min-[58rem]:` / `@min-[62rem]:`), never a viewport breakpoint, so sidebar width, scrollbars or a longer
  file count can't push them into overflow. Under the threshold each row becomes a block.

### Toolbars / filters
- One row above the table: `<Form action=… className={toolbarClasses}>` (or `<DataTableToolbar>`), with
  `SearchInput` (256px) + `NativeSelect`s + a `Button variant="outline">Filter</Button>` last. All default (32px) size.
  Every list page uses this one recipe (`.toolbar` in globals.css) — don't hand-roll grids per page.
- Phones: 2-up grid. Each control is half width; a control alone on its row grows to full width; `SearchInput` and
  `<ToolbarGroup full>` (date ranges) always take a full row. Wrap `Filter` + `Clear` in `<ToolbarGroup>` so they share a cell.
- Date range: `<ToolbarGroup full><Input type="date" className="sm:w-32" /><ToolbarRangeSeparator /><Input … /></ToolbarGroup>`.
- `Clear` (only when filtered) = `variant="ghost"` link after `Filter`.
- Order: `SearchInput` first, then selects, then `Filter`. Exception: Reports leads with the date basis + range.
- A select whose options don't fit half a phone row (e.g. "Pending verification"): `className="max-sm:basis-full"`.
- **No labels above filter controls** — use placeholder/first option text ("All roles", "Any status"); if a date range
  needs labelling use `aria-label` or a muted inline prefix. Checkboxes inline (`<label className="flex items-center gap-2 text-[13px]">`).

### Badges & status
- **`AuditActionBadge({ action })`** — `@/components/audit-action-badge`, the only mapping for audit actions (audit log, user activity):
  create/confirm/activate/reopen/restore = `success`, delete/reject/deactivate = `danger`, close/archive/password reset = `warning`,
  sign-in/out = `outline`, everything else = `neutral`. Also exports `humanizeAuditAction` / `humanizeEntityType`.
- **One rule: badges never have a dot.** `Badge`'s `dot` prop is a no-op (kept for compatibility; delete it when touching call sites).
- `Badge` (`@/components/ui/badge`): 20px, 4px radius, 12px/500, soft fill, no border.
  `success | warning | danger | violet | info | neutral | primary` for states; `secondary` for counts; `outline` for tags (currency, "Custom").
- **`StatusBadge({ status })`** — Paid=`success`, Partially paid=`warning`, Overdue=`danger`, Pending=`neutral`, Waived/Closed=`outline`.
- **`VerificationBadge({ status, verifier?, verifiedAt?, reason? })`** — Awaiting verification=`violet`, Confirmed=`success`, Rejected=`danger`;
  verifier/time line 12px muted beneath.
- Count next to a heading: `<Badge variant="secondary" className="tabular">4</Badge>` placed **inside the title**, not in `actions`.
- Don't put icons inside badges except the Super Admin shield.

### Buttons (`@/components/ui/button`)
| Variant | Use |
| --- | --- |
| `default` | The one primary action of the view/dialog |
| `outline` | Every secondary action, "Filter", "Export CSV", row "Update" |
| `ghost` | Icon buttons, tertiary actions ("Archive profile"), row overflow `…` |
| `destructive-outline` | Destructive triggers: "Delete", "Reject", "Deactivate" |
| `destructive` | **Only** the confirm button inside a destructive confirmation dialog |
| `success` | Unused (reserved). "Confirm" in the verification queue is `default` (it is that row's primary action) |
| `secondary` | Rare quiet fill |
| `link` | Inline text action |

Icons 16px (`sm`: 14px), placed before the label; trailing arrow uses `data-icon="inline-end"`.
Button icons only where they aid scanning: `Plus` on create actions, `Download` on Export, `Paperclip` on Attach,
`Trash2` on Delete, chevrons for month paging, the sync/backup glyphs (they animate while running). **No** icons on Edit,
Archive/Restore, Close/Reopen, Back, Generate.
Same action = same button everywhere: row "Update"/"Edit" → `outline size="sm"`; header "Edit …" → `outline`;
"Delete …", "Close plan", "Reject", "Deactivate" → `destructive-outline`; row overflow → `ghost icon-sm` `…`. Links styled as buttons:
`<Link className={buttonVariants({ variant: "outline" })}>` (no height overrides). Icon-only buttons need `aria-label`.

### Forms
- **`FormField({ label, htmlFor?, hint?, error?, optional?, children })`** — label above control, 6px gap, hint 12px muted, error 12px red.
- Controls: `Input`, `Textarea`, `NativeSelect` (`className` = wrapper width, `selectClassName` = element), `Select*`, `Checkbox`, `Switch`, `Label`.
- Layout: `grid gap-4`; two-up `grid gap-4 sm:grid-cols-2`; max form width `max-w-2xl` unless it's a builder.
- Sections in long forms: `FormSection` recipe below (heading + divider), **not** a Card per section.
- Actions: bottom, right-aligned, primary last: `flex justify-end gap-2 border-t border-border pt-4`.
- Inline error block: `<Alert variant="danger">` or `rounded-md border border-danger/15 bg-danger-soft px-3 py-2 text-[13px] text-danger` with `role="alert"`.

### Notices
`Alert({ variant: default|info|success|warning|danger|violet })` + `AlertTitle`, `AlertDescription`, `AlertAction`.
6px radius, 13px, compact. First child may be a lucide icon. Use at most one alert per page, directly under the header.
Long policy explanations belong in a `description`/help text, not an alert.

### Overlays
`Dialog` (8px radius, hairline border, `shadow-lg`, 16px padding; `DialogFooter` = muted bar, right-aligned actions),
`Sheet`, `Popover`, `DropdownMenu` (32px items, 13px; `DropdownMenuLinkItem render={<Link … />}`), `Tabs`
(`variant="line"` for page tabs, default = segmented control), `LinkTabs` / `SegmentedLinks` for URL-driven ones (below). Toasts: `toast.success/error` from `sonner`.

### Tabs vs segmented filter (`@/components/link-tabs`)
- **`LinkTabs`** (underline): switches between *views* of a page — the title, columns or totals change. Sits directly
  under `PageHeader`, `mb-5`. Example: Reports (Received / Missed and overdue / All instalments / Closed early).
- **`SegmentedLinks`** (segmented control with counts): narrows the *same* list by one state. Sits first in the toolbar row,
  full width on phones. Example: Users (All / Active / Inactive).

### Empty, loading, error
- `EmptyState` — small centred text, no illustration. `bare` inside tables/containers; standalone gets a hairline box (icon prop shows a 16px glyph only standalone).
- `Skeleton` for custom loaders. There is deliberately no `(app)/loading.tsx`: with Next 15.5 a route-level loading boundary made same-page navigations that only change the query (Reports tabs/periods, This month's month arrows, Audit's switch) get cancelled. The top `NavigationProgress` bar is the navigation feedback.
- `notFound()` from a signed-in page renders `(app)/not-found.tsx` inside the shell (sidebar stays); unknown URLs use the bare `app/not-found.tsx`.

### Shell (`app-shell.tsx`)
232px gray sidebar (`bg-sidebar`, hairline right border). 28px nav items, 13px/500, 16px muted icons; active = `bg-sidebar-accent` + ink.
Group labels 12px muted (not uppercase). Count badge = tiny indigo pill. User menu at the bottom: 24px avatar, name, role.
Phones: 48px white top bar with menu button + wordmark.

### Misc
`Avatar` (28px default, neutral gray initials; `sm` 24px, `lg` 36px), `ConsultantAvatar({ name, size })`, `Separator`, `Money`.

---

## 4. Class recipes (copy these)

```tsx
// Page section
<section className="mt-8">
  <SectionHeader title="Payment plans" actions={<Button variant="outline">New plan</Button>} />
  …one container…
</section>

// Bordered container (non-table content)
<div className="rounded-lg border border-border bg-card">…</div>

// Container with a header row
<div className="rounded-lg border border-border bg-card">
  <div className="flex min-h-11 items-center justify-between gap-3 border-b border-border px-4 py-2">
    <h3 className="text-[13px] font-semibold">Fieldnote Studio — accountant</h3>
    <Button variant="outline" size="sm">Edit schedule</Button>
  </div>
  …
</div>

// Key–value detail list (settings/status/profile facts)
<dl className="divide-y divide-border rounded-lg border border-border bg-card text-[13px]">
  <div className="flex items-center justify-between gap-4 px-4 py-2.5">
    <dt className="text-muted-foreground">Spreadsheet</dt>
    <dd>…</dd>
  </div>
</dl>

// Inline summary inside a container (e.g. plan totals) — reuse the strip
<StatGrid className="rounded-none border-0 border-b">
  <StatCard label="Total" value={<Money … />} /> …
</StatGrid>

// Toolbar
<form method="get" action="/consultants" className={toolbarClasses}>
  <SearchInput name="q" placeholder="Search name" />
  <NativeSelect name="currency" className="sm:w-40">…</NativeSelect>
  <label className="flex items-center gap-2 text-[13px]"><Checkbox name="archived" /> Include archived</label>
  <Button type="submit" variant="outline">Filter</Button>
</form>

// Table cell with secondary line
<TableCell>
  <div className="font-medium">{name}</div>
  <div className="text-xs text-muted-foreground">{company} · #{n}</div>
</TableCell>

// Money / date / count cell
<TableCell className="text-right tabular"><Money … /></TableCell>

// Form section (long forms: consultant, plan, role)
<section className="grid gap-4 border-t border-border pt-6 first:border-t-0 first:pt-0">
  <div>
    <h2 className="text-sm font-semibold">Details</h2>
    <p className="text-[13px] text-muted-foreground">Shown in the user list.</p>
  </div>
  <div className="grid gap-4 sm:grid-cols-2">…FormFields…</div>
</section>

// Form actions
<div className="mt-6 flex justify-end gap-2 border-t border-border pt-4">
  <Button variant="outline">Cancel</Button>
  <Button type="submit">Save changes</Button>
</div>

// Sticky save bar (role editor)
<div className="sticky bottom-0 -mx-4 mt-6 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-3 sm:-mx-6 sm:px-6">…</div>

// Checklist group (permissions): one bordered list per group, rows divided
<div className="rounded-lg border border-border bg-card">
  <div className="flex h-10 items-center justify-between border-b border-border px-4 text-[13px] font-semibold">Payments <span className="text-xs font-normal text-muted-foreground tabular">3/3</span></div>
  <ul className="divide-y divide-border">
    <li className="flex gap-3 px-4 py-2.5"><Checkbox /> <div><div className="text-[13px] font-medium">Verify payments</div><div className="text-xs text-muted-foreground">…</div></div></li>
  </ul>
</div>

// Text link
<Link className="text-[13px] font-medium text-primary hover:underline">Full missed report</Link>

// Meta separator
<span className="text-subtle-foreground">·</span>
```

---

## 5. Do / Don't

| Do | Don't |
| --- | --- |
| One summary strip (`StatGrid`) | Rows of separate KPI cards with icons in tinted squares |
| `SectionHeader` + one bordered container | Card → header → card → table nesting |
| Breadcrumb on nested pages only | Eyebrow labels ("Profiles", "Administration") above titles |
| 20px page title, short or no description | 24px+ titles + two-line subtitles on every page |
| Plain soft badges, 4px radius | Rounded pills with dots / rings |
| Indigo only for primary/links/active/focus | Indigo/violet icons, coloured section headings |
| Hairlines (`border-border`) | `shadow-*` on containers, dashed boxes for content |
| `outline` for secondary actions | Multiple solid buttons in one view |
| `destructive-outline` triggers, solid red only in confirm dialog | Solid red buttons in tables |
| `tabular` on numbers/dates | `tabular-nums` on whole tables or text |
| Compact `EmptyState bare` | Large centred icon illustrations |
| Filter controls without labels, in one row | Label-above-every-filter grids |
| Token classes (`text-danger`, `bg-muted`) | Raw palette classes (`text-red-600`, `bg-slate-50`) |
