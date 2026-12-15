# Stable table formulas

A formula starts with `=`. Function names are case-insensitive. Use a dot for
decimals in formulas and commas between arguments. Referenced cells can also
contain decimal commas, such as `8,50`.

## Invoice total

`{{total}}` returns the VAT-inclusive amount due across all mapped XRechnung
item groups, with two decimals and no currency symbol. Use
`{{total}} {{currency}}` in a label or `=ROUND({{total}} / 2, 2)` in a cell.
The total follows the mapped items when rows move. It is available after
the item amounts have been calculated, so keep it out of formulas that
determine those amounts. Fix any mismatched totals in **XRechnung Settings**.

## Manual VAT rates

Enter a rate under **XRechnung → VAT rate (%)**. The shortcode `{{vatRate}}`
returns `7` or `19` when all item groups share the same manual rate. Use
`VAT {{vatRate}}%` in a label or `=ROUND(C7 * {{vatRate}}%, 2)` in a cell.
For groups with different manual rates, use `{{vatRate1}}`, `{{vatRate2}}`
and so on. Automatic and cell-linked rates leave the shortcode blank.

## Supported functions

### Calendar dates

Use `{{issueDate}}`, `{{dueDate}}` or `{{deliveryDate}}` directly in a formula.
The result updates when you edit **Invoice Data**. A date can also come from a
cell containing a date such as `2026-03-08` or from a quoted ISO date.

| Function | Example | Result for 8 March 2026 |
| --- | --- | --- |
| `DAY` | `=DAY({{issueDate}})` | 8 |
| `MONTH` | `=MONTH({{issueDate}})` | 3 |
| `YEAR` | `=YEAR({{issueDate}})` | 2026 |
| `DATEFORMAT` | `=DATEFORMAT({{issueDate}}, "DD.MM.YYYY")` | 08.03.2026 |

`DAY`, `MONTH` and `YEAR` return numbers, so `=DAY({{issueDate}}) + MONTH({{issueDate}})`
returns 11 for that example. To produce text, use `DATEFORMAT`. Choose
`D` or `DD` for the day, `M` or `MM` for the month, and `YY` or `YYYY` for the year.
Double letters pad single-digit days and months with a zero. The tokens are
case-insensitive. You can separate them with spaces, dots, slashes, commas or
hyphens, or use `"YYYYMMDD"` for a compact date.

Use a **Plain** column for dates. Text frames and Girocode fields also
accept embedded expressions like `Due {{=DATEFORMAT({{dueDate}}, "D/M/YY")}}`.
A blank or invalid date produces `#VALUE!`. Calendar dates use the day
as entered, independent of the computer's time zone.

### Time and duration

Durations use **decimal hours** in calculations. With `2h 45m` in B1, the
following examples show the results in a **Plain** column.

| Function | Example | Result |
| --- | --- | --- |
| `DUR2HOURS` | `=DUR2HOURS(B1)` | 2.75 hours |
| `DUR2MINUTES` | `=DUR2MINUTES(B1)` | 165 minutes |
| `DUR2SECONDS` | `=DUR2SECONDS(B1)` | 9900 seconds |
| `DUR2DAYS` | `=DUR2DAYS("36h")` | 1.5 days of 24 hours each |
| `MINUTES2DUR` | `=MINUTES2DUR(165)` | 2.75 hours |
| `TIME` | `=TIME(2, 45)` | 2.75 hours |
| `HOUR` | `=HOUR(B1)` | 2 whole hours |
| `MINUTE` | `=MINUTE(B1)` | 45 remaining minutes |

Use double quotes around a duration typed directly in a formula, as in
`=DUR2MINUTES("2:45h")`. When entering a duration in a cell by itself, omit
the quotes. `TIME(hours, minutes)` accepts nonnegative whole numbers and
keeps hours beyond 24. It also accepts minutes over 59, so `=TIME(0, 90)`
returns 1.5. Subtract times to calculate elapsed hours.

For **Column format**, choose **Duration** to display 2.75 as `2h 45m`.
Use **Plain** for results in minutes, seconds, or days. An invoice's
Duration field always expects hours or a duration string.

### Summaries

These functions accept one or more numbers, cells, ranges, or expressions.
They skip blank cells and text labels, include numeric zeroes, and propagate
errors from referenced formulas.

| Function | Example | Result |
| --- | --- | --- |
| `SUM` | `=SUM(Items!C1:C6, D1, 25)` | Total of all inputs |
| `AVERAGE` | `=AVERAGE(B1:B6)` | Arithmetic mean |
| `MIN` | `=MIN(B1:B6)` | Smallest value |
| `MAX` | `=MAX(B1:B6)` | Largest value |
| `COUNT` | `=COUNT(B1:B6)` | Number of numeric inputs, including durations |
| `PRODUCT` | `=PRODUCT(B1, Rates!C1)` | All inputs multiplied together |

With no numeric inputs, `AVERAGE` returns `#DIV/0!` and the others return 0.
For a range of durations, sum first and then convert with
`=DUR2MINUTES(SUM(B1:B6))`.

### Math and rounding

| Function | Example | Result |
| --- | --- | --- |
| `ROUND` | `=ROUND(12.345, 2)` | 12.35, with ties rounded away from zero |
| `ROUNDUP` | `=ROUNDUP(-1.21, 1)` | −1.3, away from zero |
| `ROUNDDOWN` | `=ROUNDDOWN(-1.29, 1)` | −1.2, toward zero |
| `CEILING` | `=CEILING(2.6, 0.25)` | 2.75, rounded up to a multiple of 0.25 |
| `FLOOR` | `=FLOOR(2.6, 0.25)` | 2.5, rounded down to a multiple of 0.25 |
| `INT` | `=INT(-1.2)` | −2, rounded down to an integer |
| `ABS` | `=ABS(-15)` | 15, the absolute value |
| `MOD` | `=MOD(165, 60)` | 45, the remainder with the divisor's sign |
| `POWER` | `=POWER(2, 3)` | 8, two raised to the third power |
| `SQRT` | `=SQRT(81)` | 9, the square root |

`ROUND`, `ROUNDUP`, and `ROUNDDOWN` take an optional number of decimal
places from −15 to 15. The default is 0. Negative places round to the left
of the decimal point, so `=ROUND(125, -1)` returns 130. The optional second
argument to `CEILING` and `FLOOR` is a positive multiple and defaults to 1.

## Hourly invoice examples

- Calculate hours worked after a break with `=TIME(17, 30) - TIME(9, 0) - "45m"` (7.75 hours).
- Round a duration in B1 up to the next quarter hour with `=CEILING(B1, 0.25)`.
- Calculate a net amount at a shared hourly rate with `=ROUND(DUR2HOURS(B1) * Rates!C1, 2)`.

## Cell references and calculations

Cross-table names are case-insensitive and must be unique when referenced.
For names with spaces or apostrophes, use single quotes and double any
apostrophes inside the name, as in `='John''s Rates'!B3`.

Select a formula cell to highlight its inputs. The colored labels below the cell
field in Properties match the highlights on the page. Each distinct reference
gets a color in order of appearance, starting with blue, green, then orange.
The palette repeats after eight colors. A range uses one color, and the first
reference wins where ranges overlap. The highlights refresh as you edit and
when you leave the field. They stay out of PDF preview and print.

Referenced durations such as `2h 45m`, `2:45h`, `2:45`, `2h` and `45m` become
decimal hours in arithmetic and SUM. For example, with `2h 45m` in B1 and 60
in Rates!C1, `=B1*Rates!C1` returns 165. A direct reference preserves the entered
text. Minutes following hours must be 0–59; standalone `90m` is also valid.
Choose the column's **Duration** display format to show a numeric sum of hours
as hours and minutes, or **EUR** to format numeric money with two decimals.

### Editing the starter spreadsheet

Every amount, label and total is editable. In the sample, column B contains
durations and column C contains amounts. Examples from the **Items** table
are shown below.

| Cell | Formula | Purpose |
| --- | --- | --- |
| C1 | `=ROUND(B1 * Rates!C1, 2)` | Work at the shared rate |
| B7 | `=SUM(B1:B6)` | Time worked |
| C7 | `=SUM(C1:C6)` | Net subtotal |
| C8 | `=ROUND(C7 * 19%, 2)` | VAT |
| C9 | `=ROUND(C7 + C8, 2)` | Total due |

For a fixed fee, enter a number in column C and leave B empty. The VAT
caption is ordinary text. Edit it when changing the percentage in the formula.

In **Girocode → Amount**, use `=Items!C9` to link the sample's total.
A new invoice starts with one work row, so its total is `=Items!C4`.
In text frames, a standalone formula shows the result. Embed a formula
with double braces to combine it with text, as in `Total {{=Items!C9}} EUR`.
Numeric text-frame results use two decimal places except for date parts. Invoice metadata
shortcodes such as `{{number}}` continue to work.

When you insert a row, single-cell formulas that reference the selected
row are copied with those references adjusted. Values and formulas with
ranges stay in the original row. Adding a row just above a summary
extends ranges in that summary that ended on the preceding row.

The stored expression points to table, row and column IDs, not A1 coordinates. A direct reference follows its original cell when rows or columns are inserted or the table is renamed. A range follows both of its endpoints and includes cells inserted between them. Deleting a referenced cell, table, or range endpoint displays `#REF!`; it never silently binds to a neighboring cell. The formula display is reconstructed using live coordinates. A printed `#REF!` is diagnostic, not a valid new address; replace it with a real address to repair the formula.

Arithmetic supports `+`, `-`, `*`, `/`, trailing `%` and parentheses. In arithmetic,
blank cells count as zero and text labels produce `#VALUE!`. Formulas can only
call the functions listed above. The editor checks for circular references
at evaluation time. `$A$1` is accepted, though all references are already
stable and there is no spreadsheet-style relative fill. Formulas use
floating-point numbers. Invoice export and signing use the invoice data
model's separate validation and money rounding.
