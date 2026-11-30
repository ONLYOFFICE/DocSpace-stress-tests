# Upload samples

The files the upload journey (j4) sends. They are copies of the sample documents of
`server/common/resources/DocStore/sample/en-US/my/` (ONLYOFFICE DocStore, Apache License 2.0):

| File | Source | Size |
|------|--------|------|
| `sample.docx` | `ONLYOFFICE Document Sample.docx` | 410 390 B |
| `sample.xlsx` | `ONLYOFFICE Spreadsheet Sample.xlsx` | 76 825 B |
| `sample.pptx` | `ONLYOFFICE Presentation Sample.pptx` | 87 354 B |
| `sample.pdf` | `ONLYOFFICE Resume Sample.pdf` | 1 329 569 B |

`npm run bundle` copies this folder to `dist/assets/`, where k6 reads it (`open()` resolves paths
against the script). Every VU holds its own copy of the files in memory, about 1.9 MB per VU.
