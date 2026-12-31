# Building ParaSoft

On Windows x64, use Node.js 22 or newer and PowerShell 7.

```powershell
npm ci
npm run runtime
npm start
```

Run `npm test` for the regression tests. Run `npm run dist` to build the Windows installer into `dist/`. The [release workflow](../.github/workflows/windows.yml) builds the installer on GitHub.

### Optional local comparison build

The comparison helper uses Python 3.13 x64 at build time. Put each repository's `config.json`, `tokenizer.json` and `onnx/model_quantized.onnx` together directly under `dist/<repository name>/`, keeping the model filename. The tested revisions are [chatgpt-detector-roberta-ONNX](https://huggingface.co/onnx-community/chatgpt-detector-roberta-ONNX/tree/5e322d03f252be8c091b9d39189cd22269c95192) and [roberta-base-openai-detector-ONNX](https://huggingface.co/onnx-community/roberta-base-openai-detector-ONNX/tree/54895bd11f34b47a01369d25b2255224717409b8).

Run the following before packaging. The helper and model files go into `vendor/scoring`. No online scoring service is used.

```powershell
pwsh -NoProfile -File scripts/prepare-scoring.ps1
python -m pip install --target dist/detector-libs numpy==2.6.0 onnxruntime==1.32.0 tokenizers==1.0.1
python -m pip install --target dist/detector-build pyinstaller==6.22.3
pwsh -NoProfile -File scripts/build-scorer.ps1
```
