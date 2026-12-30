# Receivables aging assistant

[简体中文](README.md) · English

Read outstanding amounts, overdue aging and customer balances as of a chosen date.

Runs in your browser on this device. No sign-up and no paid API. The demo data is fictional.

[Use online](https://tianchaodaxing-beep.github.io/pandao-receivables/) · [Download](https://github.com/tianchaodaxing-beep/pandao-receivables/releases/latest) · [All tools](https://github.com/tianchaodaxing-beep/pandao-open-tools)

![Preview](docs/preview.png)

## Getting started

Download the release archive, unzip it and open `index.html`. On Windows you can also double-click `启动工具.cmd`. Keep the whole folder; copying only the HTML file will not work.

1. Enter the as-of date and one currency.
2. Edit or import invoice ID, customer, due date, invoice amount and amount received.
3. Results recalculate live; invoices due within 7 days are flagged separately.
4. Pick Chinese, English or Korean in the customer table, then copy a polite reminder or an overdue chase.

## Files and data

Spreadsheets may be `.xlsx`, `.xls`, `.csv` or `.tsv`; only the first worksheet is read. One file holds at most 20,000 rows and 10 MB.

Input is processed on this device and is never uploaded by the tool; external feedback links open GitHub. You keep the exported files. This version does not save input automatically, so export what you need before closing.

## Scope

Invoice IDs must be unique and the amount received cannot exceed the invoice amount. The as-of date only drives the overdue day count; it never changes the invoices.

## Development and licence

Run `npm test` with Node.js 20 or newer. The page itself needs no Node.js and no dependencies.

1.1.0 rebuilds the interface and the maths: results recalculate live, the demo badge hides as soon as you edit, three cross-market presets and a one-step undo are added, and A4 white-paper printing is supported.

Free for personal and non-commercial use. Commercial use requires a separate written licence from [tianchaodaxing@gmail.com](mailto:tianchaodaxing@gmail.com). See [the licence](LICENSE).

Releases up to 1.0.5 keep the licence they shipped with. The spreadsheet library licence is in [third-party notices](THIRD_PARTY_NOTICES.md).

## Feedback and custom work

[Open an issue or a custom request](https://github.com/tianchaodaxing-beep/pandao-receivables/issues)
