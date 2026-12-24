# ParaSoft

ParaSoft is a free Windows desktop editor that rewrites drafts with a model running on your PC. Compare the original and rewrite side by side, edit the result, and export it in the format you need.

## Download for Windows

1. Open [GitHub Releases](https://github.com/puuq/parasoft/releases) and download `ParaSoft-Setup-*-x64.exe`.
2. Install ParaSoft on a Windows 10 or 11 x64 PC.
3. Open a PDF, DOCX, or TXT file, or paste text into **Original**, then click **Rewrite**. ParaSoft edits sentences in context and keeps recognized headings and paragraphs in order.
4. Confirm the one-time 1.12 GB model download. Keep roughly 2 GB of free disk space for the installation and model.
5. Review or edit the result. If a **Review paragraphs** link appears, check the flagged paragraphs against the original. Choose **DOCX**, **PDF**, or **TXT**, then click **Export**.

The model runs on the CPU. Longer drafts take longer and are processed in sections. No subscription, account, or API key is required. The app contacts Hugging Face to download the model weights. Your drafts are processed locally and can be rewritten and exported offline after setup. The app does not save a draft history.

PDF import extracts selectable text. Image-only or scanned PDFs require OCR before import. ParaSoft uses the text of the source document and creates a fresh export. Original page layout, tables, images, and Word styles do not carry over. Check names, citations, numbers, and technical terms in the rewrite before using it.

ParaSoft keeps sentences with recognized citations, quotes, and certain explicit signals of cause, timing, or scope intact. It checks other edits for changes to detected names and numbers and keeps the original wording if a check fails. The local model also flags possible changes in meaning for review. Its review can miss changes, so check important passages yourself.

The installer is unsigned. Windows may show a SmartScreen prompt on first install.

To update ParaSoft, close it and run the new installer from GitHub Releases over your current installation. The app reuses the downloaded model when the version uses the same model.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl+O | Open document |
| Ctrl+Enter | Rewrite |
| Ctrl+S | Export rewrite |

## Build from source

Use Node.js 22 or newer and PowerShell 7 on Windows x64.

```powershell
npm ci
npm run runtime
npm start
```

`npm run dist` creates the NSIS installer in `dist/`. ParaSoft pins and checks the llama.cpp runtime archive during the build and verifies the model file on first download. The GitHub Actions workflow builds the installer on pushes to `main` and attaches it to GitHub Releases when a version tag is pushed.

The app uses Electron, llama.cpp, Qwen 2.5, PDF.js, Mammoth, and docx. See [third-party notices](THIRD-PARTY.md) for details.
