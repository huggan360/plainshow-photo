# Parts by others

| Part | License | Where |
| --- | --- | --- |
| [LibRaw](https://www.libraw.org/), through [libraw-wasm](https://github.com/ybouane/LibRaw-Wasm) (ISC) | LGPL 2.1 | `libraw.wasm`, a separate file that can be replaced |
| [React](https://react.dev/) | MIT | the interface |
| [Outfit](https://github.com/Outfitio/Outfit-Fonts), [Bree Serif](https://fonts.google.com/specimen/Bree+Serif) | SIL OFL 1.1 | the interface |
| [Boxicons](https://boxicons.com/) | MIT, see `boxicons-LICENSE.txt` | the interface |
| [ONNX Runtime](https://onnxruntime.ai/) | MIT | beside the program |
| [WebGPU plugin for ONNX Runtime](https://pypi.org/project/onnxruntime-ep-webgpu/) | MIT, with others' parts in `onnxruntime-webgpu.txt` | beside the program |
| [Qt](https://www.qt.io/) with WebEngine | LGPL 3 | Windows archive |

The AI models are not part of this repository or its archives. The program downloads them when they are first used:

| Model | License as given by its source | From |
| --- | --- | --- |
| BiRefNet lite (subject) | MIT | [gamut-models](https://huggingface.co/GamutPhoto/gamut-models) |
| skyseg (sky) | MIT | gamut-models |
| SAM 2.1 tiny (object) | Apache 2.0 | gamut-models |
| Depth Anything 3, large, single photos (depth) | Apache 2.0, ByteDance, see `depth-anything-3-LICENSE.txt` | [depth-anything](https://huggingface.co/depth-anything/DA3MONO-LARGE), converted with `ops/depth.py` and kept in this repository's `models-1` release |
| Depth Anything V2 Small (depth, light) | Apache 2.0 | [onnx-community](https://huggingface.co/onnx-community/depth-anything-v2-small) |
| CLIP ViT-B/32 (what a photo is of) | MIT, OpenAI | [Xenova](https://huggingface.co/Xenova/clip-vit-base-patch32) |
| NAFNet, width 32, SIDD (denoise) | MIT, see `nafnet-LICENSE.txt` | [megvii-research](https://github.com/megvii-research/NAFNet), converted with `ops/denoise.py` and kept in this repository's `models-1` release |
| PP-MobileSeg base, ADE20K (what surfaces are made of) | Apache 2.0, PaddlePaddle | [srom5](https://huggingface.co/srom5/pp-mobileseg-base-ade20k-onnx) |
| IS-Net (subject, light) | Apache 2.0 | [rembg](https://github.com/danielgatis/rembg/releases) |
