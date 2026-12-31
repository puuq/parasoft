"""Score UTF-8 JSON arrays from stdin, without storing or sending the text."""
import json
import sys
from pathlib import Path

root = Path(sys.executable).parent if getattr(sys, 'frozen', False) else Path(__file__).resolve().parents[1] / 'dist'
if not getattr(sys, 'frozen', False):
    sys.path.insert(0, str(root / 'detector-libs'))
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


def load(name, label):
    path = root / name
    index = json.loads((path / 'config.json').read_text())['label2id'][label]
    tokenizer = Tokenizer.from_file(str(path / 'tokenizer.json'))
    if hasattr(tokenizer, 'compile'):
        tokenizer = tokenizer.compile()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(str(path / 'model_quantized.onnx'), options,
                                   providers=['CPUExecutionProvider'])

    def classify(text):
        ids = np.array([tokenizer.encode(text).ids], dtype=np.int64)
        if ids.shape[1] > 512:
            return None
        logits = session.run(None, {'input_ids': ids, 'attention_mask': np.ones_like(ids)})[0][0]
        weights = np.exp(logits - logits.max())
        return float(weights[index] / weights.sum()) * 100
    return classify


if __name__ == '__main__':
    first = load('chatgpt-detector-roberta-ONNX', 'ChatGPT')
    second = load('roberta-base-openai-detector-ONNX', 'Fake')
    for line in sys.stdin.buffer:
        print(json.dumps([[first(text), second(text)] for text in json.loads(line)],
                         allow_nan=False), flush=True)
