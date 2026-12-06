# Spreadsheet exports

Every existing download action exports UTF-8 CSV for Excel, Numbers, LibreOffice or Google Sheets. Exports use a byte-order mark for Unicode recognition, CRLF rows, quoted cells and escaped embedded quotes. Strings that could be treated as formulas are prefixed with an apostrophe; numeric negative amounts remain numeric. No formulas are executed or added to a report.

- **Simulation results CSV** includes the starting budget, outcome summary, annual percentiles and sample paths, both debt strategy schedules when applicable, annual cash flows, distribution, assumptions, warnings, market calibration, input settings, selected nodes and internal connections. Dollar units distinguish inflation-adjusted forecasts from nominal cash flows. Rates and probabilities are labeled as decimal fractions; loan APRs remain percentages.
- **Saved runs CSV** uses the original saved inputs and results, with title and save timestamp. Exporting does not recalculate a forecast.
- **Asset estimates CSV** includes the reviewed amount, currency, source, timestamp and unverified status.
- **Audit CSV** retains its year-by-year numerical table and uses the same CSV writer.
- **Scenario CSV** is a rectangular table containing node, connection and assumption records, including IDs, layout, purpose and archived/disabled state. Restore it with **Import scenario** in the canvas menu. Use **Import spreadsheet CSV** for ordinary bank/Excel sheets. Older scenario JSON backups remain accepted by Import scenario; no current export button downloads JSON.

The scenario CSV's format marker and column schema are validated before restoration, then passed through the existing graph limits and value validation. Formula escaping is reversed only for this known export format so labels can be restored faithfully. Editing IDs or connection endpoints manually can invalidate a backup.

CSV is a values-only format: it does not carry Excel styling or charts. Financial values remain unrounded in result reports; Excel can format their displayed decimals without losing calculation precision. The exporter reports the existing model outputs rather than adding spreadsheet calculations.
