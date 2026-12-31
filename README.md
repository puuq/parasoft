<p align="center">
  <img src="assets/icon.png" width="64" alt="">
</p>

<h1 align="center">ParaSoft</h1>

<p align="center">A local editor for Windows. Clean up a draft, compare every edit, and export the result.</p>

<p align="center">
  <strong><a href="https://github.com/puuq/parasoft/releases/latest">Download for Windows x64</a></strong> ·
  <a href="#set-up-rewrite">Set up Rewrite</a> ·
  <a href="docs/build.md">Build from source</a>
</p>

![ParaSoft showing a footbridge announcement before and after Polish](assets/workspace.png)

## Your first edit

1. Open the [latest release](https://github.com/puuq/parasoft/releases/latest) and run the `ParaSoft-Setup-…-x64.exe` installer on Windows 10 or 11.
2. Paste text into **Original** or drop a PDF, DOCX, or TXT file into the window.
3. Click **Polish**. It works immediately, even offline. In the example above, it removes a repeated “the” and shortens “on a regular basis” to “regularly.”
4. Click **Review changes** under the result. Edit the right-hand draft directly, then **Copy** or **Export** it.

![Review changes highlights removed words on the left and additions on the right](assets/changes.png)

ParaSoft flags changes to numbers and missing citations it recognizes. Check quotations, names, and the meaning of each edit before you use the result.

## Set up Rewrite

<table>
<tr>
<td width="49%">

**Rewrite** uses Qwen3.5 4B to rephrase sentences on your CPU. The first time you click it, ParaSoft asks to download [the model](https://huggingface.co/bartowski/Qwen_Qwen3.5-4B-GGUF) from Hugging Face.

Allow **3.0 GB** for the download. We recommend **8 GB RAM**. You can pause and resume. ParaSoft verifies the file and reuses it on later launches.

</td>
<td><img src="assets/setup.png" alt="The one-time Qwen download prompt with size and memory requirements"></td>
</tr>
</table>

Drafts stay on your computer. After setup, both editing modes work offline without an account or API key. Longer rewrites can take several minutes. ParaSoft may keep the original wording when an edit fails its checks.

**Compare scores** is optional and slower. It compares alternative edits using two local RoBERTa classifiers. Open **Review changes** after rewriting to see the scores. The classifiers help choose the wording, so their scores cannot independently establish who wrote a passage. No score is guaranteed.

## Files and shortcuts

PDF import reads selectable text. Scans need OCR first. Exports create a new PDF, DOCX, or TXT file from the edited text. To preserve page layout, tables, or images, copy the result back into your original document.

| Open | Polish | Rewrite | Export |
| --- | --- | --- | --- |
| Ctrl+O | Ctrl+Enter | Ctrl+Shift+Enter | Ctrl+S |

<details>
<summary>Check the Windows installer</summary>

The installer is unsigned, so Windows may show a SmartScreen warning. Download from [GitHub Releases](https://github.com/puuq/parasoft/releases/latest). In your Downloads folder, run the following PowerShell command and compare the SHA-256 hash with the release asset digest.

```powershell
Get-FileHash -Path .\ParaSoft-Setup-*-x64.exe -Algorithm SHA256
```

</details>

## Project

[Build instructions](docs/build.md) · [MIT license](LICENSE) · [Third-party software](THIRD-PARTY.md)

[Report an issue](https://github.com/puuq/parasoft/issues) with your app version and steps to reproduce it. Use a short, non-sensitive example in public reports.
