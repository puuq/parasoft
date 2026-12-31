# Third-party software

- [Electron](https://github.com/electron/electron) is MIT-licensed and includes separate Chromium and dependency notices in the packaged application.
- [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/b13638) is MIT-licensed. The pinned Windows CPU runtime is bundled with its upstream license.
- ParaSoft downloads Qwen from Hugging Face after you approve it, and verifies the pinned file's checksum.
- **Qwen3.5 4B** is Apache-2.0 licensed. [Qwen model card](https://huggingface.co/Qwen/Qwen3.5-4B) · [Bartowski GGUF quantization](https://huggingface.co/bartowski/Qwen_Qwen3.5-4B-GGUF)
- [PDF.js](https://github.com/mozilla/pdf.js) is Apache-2.0 licensed.
- [Mammoth](https://github.com/mwilliamson/mammoth.js) is BSD-2-Clause licensed.
- [docx](https://github.com/dolanmiu/docx) is MIT-licensed.
- [electron-builder](https://github.com/electron-userland/electron-builder) is MIT-licensed and uses [NSIS](https://nsis.sourceforge.io/License) to produce the installer.
- ParaSoft’s editing instructions draw on the MIT-licensed Humanize skill. [Humanize](https://github.com/harshaneel/humanize)
- JsDiff provides the word-by-word comparison under the BSD-3-Clause license. [JsDiff](https://github.com/kpdecker/jsdiff)
- The optional local comparison helper runs quantized [ChatGPT RoBERTa](https://huggingface.co/onnx-community/chatgpt-detector-roberta-ONNX) and [OpenAI RoBERTa](https://huggingface.co/onnx-community/roberta-base-openai-detector-ONNX) with Python, NumPy, Hugging Face Tokenizers and ONNX Runtime. PyInstaller builds the helper.
