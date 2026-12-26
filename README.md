<p align="center">
  <img src="assets/icon.png" width="68" height="68" alt="">
</p>

<h1 align="center">ParaSoft</h1>

<p align="center"><strong>Free, open-source document rewriting for Windows.</strong><br>
Open a file or paste a draft, click Polish, and compare both versions side by side.</p>

<p align="center"><a href="https://github.com/puuq/parasoft/releases/latest"><strong>Download for Windows</strong></a> · <a href="#how-it-runs-offline">How it runs offline</a> · <a href="#build-from-source">Build from source</a></p>

![ParaSoft showing a test report and its editable result side by side](assets/workspace.png)

## Get started

1. Download the `ParaSoft-Setup-*-x64.exe` installer from the [latest GitHub release](https://github.com/puuq/parasoft/releases/latest) and run it on **Windows 10 or 11 x64**.
2. Open a **PDF, DOCX, or TXT** file, or paste text into **Original**. Click **Polish** to clean up common wording and layout issues offline. Polish works without a model download.
3. Review and edit the result, then copy it or export it as **DOCX, PDF, or TXT**.

ParaSoft is free to use without an account, API key, or subscription. To update, close the app and run the latest installer over your current version. The app reuses a downloaded model when the release uses the same model.

> **Windows installer notice.** The installer is unsigned, so Windows may show a SmartScreen prompt. The official downloads are under [GitHub Releases](https://github.com/puuq/parasoft/releases).

<details>
<summary>Verify the installer download</summary>

GitHub publishes a SHA-256 digest for each uploaded installer in the [latest release metadata](https://api.github.com/repos/puuq/parasoft/releases/latest). In PowerShell, run the command below in your download folder and compare the hash for your installer with the matching asset’s `digest` value.

```powershell
Get-FileHash -Path .\ParaSoft-Setup-*-x64.exe -Algorithm SHA256
```

</details>

## Working with drafts

- **Polish a draft.** Fix common duplicate words, spacing, and clear line wraps. ParaSoft simplifies a small set of wordy phrases and flags repeated sentence openings for review.
- **Rewrite with optional Gemma.** Restructure sentences with one click. ParaSoft checks edits against detected names, citations, numbers, and qualifiers. It retries retained sentences once and can combine neighboring sentences that repeat the same idea.
- **Review changes.** Highlight additions and removals side by side and flag detected author–year or numeric citations that disappeared, plus added or removed number values. If Rewrite kept original wording, you can expand its notes here.
- **Clean up pasted PDF text.** ParaSoft joins obvious line wraps in pasted prose. If breaks remain, select the affected text and click **Join wraps** under **Original**. You can undo the change with **Ctrl+Z**.
- **Export clean text.** ParaSoft reads selectable PDF text. Run OCR on scanned pages before importing them. Exports create fresh documents from the edited text. To keep the original layout, tables, or images, copy the revision back into your source document.

Review the finished draft for meaning and accuracy, especially dates, quotations, and technical details. The checks can miss changes.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| **Ctrl+O** | Open a document |
| **Ctrl+Enter** | Polish |
| **Ctrl+Shift+Enter** | Rewrite |
| **Ctrl+S** | Export the result |

## How it runs offline

Polish uses built-in editing rules. For a full rewrite, click **Rewrite** and approve the one-time **7.66 GB** Gemma download if prompted. We recommend allowing **10 GB** of free disk space and using at least **16 GB of RAM** for Gemma. ParaSoft verifies the model and runs it locally on your CPU. Drafts stay on your device, and the app keeps no draft history. [Gemma 4 12B model download](https://huggingface.co/bartowski/gemma-4-12B-it-GGUF) · [llama.cpp runtime](https://github.com/ggml-org/llama.cpp)

Rewriting takes a few minutes for a short document on a typical desktop CPU. ParaSoft rewrites longer drafts in sections and shows its progress.

## Build from source

On Windows x64, use Node.js 22 or newer and PowerShell 7.

```powershell
npm ci
npm run runtime
npm start
```

Run `npm test` for the regression tests. Run `npm run dist` to build the Windows installer into `dist/`. The [release workflow](.github/workflows/windows.yml) builds the installer on GitHub.

## License and feedback

ParaSoft’s source code is licensed under the [MIT License](LICENSE). The [third-party notices](THIRD-PARTY.md) cover the bundled components and the downloadable model.

Report a bug or suggest an improvement on [GitHub Issues](https://github.com/puuq/parasoft/issues). Include the app version and steps to reproduce the issue. A short, non-sensitive example is enough for most text or import bugs.
