# Stable table formulas

A formula starts with `=`. Examples: `=B2*C2`, `=SUM(D2:D5)`, `=SUM(Items!D2:D5)*(1-10%)`, `='Shipping rates'!B3`. Use a dot for decimals typed into formulas and commas between SUM arguments. Plain cell values can be numbers or numeric text; simple comma decimals also work in referenced cells. Cross-table names are case-insensitive and must be unique when referenced. For names with spaces or apostrophes, wrap the name in single quotes and double apostrophes inside the name.

## Supported functions

- **`SUM`** adds numbers, cells, and ranges. It ignores text labels and counts
  durations in decimal hours. Examples include `=SUM(B1:B6)` and `=SUM(Items!C1:C6, D1, 25)`.

`SUM` is currently the only named function. Both `SUM` and `sum` work.

## Cell references and calculations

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

Hourly invoice tables calculate their Net amount cells automatically; these
values can be referenced with `=Items!C1` or `=SUM(Items!C1:C6)`. Flat-fee rows
use the number or formula entered in their Net amount cell. The shared hourly
rate can be a number or a stable cell formula. Hourly billing rounds each net
line to cents using exact minute quantities; the automatic summary includes
inserted rows without changing a SUM range. Generic SUM ranges retain the
endpoint behavior described below.

The stored expression points to table, row and column IDs, not A1 coordinates. A direct reference follows its original cell when rows or columns are inserted or the table is renamed. A range follows both of its endpoints and includes cells inserted between them. Deleting a referenced cell, table, or range endpoint displays `#REF!`; it never silently binds to a neighboring cell. The formula display is reconstructed using live coordinates. A printed `#REF!` is diagnostic, not a valid new address; replace it with a real address to repair the formula.

Arithmetic supports `+`, `-`, `*`, `/`, trailing `%`, parentheses, and `SUM` of values or ranges. Blank cells count as zero and arithmetic on a text label is an error. SUM ignores text labels. There is no execution of JavaScript, and references are checked for cycles at evaluation time. `$A$1` is accepted, but all references are already stable and there is no spreadsheet-style relative fill. Formula math uses ordinary floating-point JavaScript numbers, so invoice export and signing must derive money from a separately validated and explicitly rounded invoice data model rather than from arbitrary visual cells.
