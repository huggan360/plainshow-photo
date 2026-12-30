"""Writes the depth model the program downloads: Depth Anything 3, the large one for single photos (Apache-2.0,
ByteDance-Seed), at a fixed size, giving nearness with the sky at 0.

depth.py <Depth-Anything-3 checkout> <DA3MONO-LARGE/model.safetensors> <out.onnx>
needs torch, onnx, onnxscript, onnxconverter-common, safetensors, einops, omegaconf and addict
"""
import sys

import onnx
import torch
from onnxconverter_common import float16
from safetensors.torch import load_file
from torch import nn

SIDE = 672
source, weights, out = sys.argv[1:4]
sys.path.insert(0, source + '/src')
if not hasattr(torch.jit, 'script'):  # gone from newer versions, and only a speed-up here
    torch.jit.script = lambda f, *a, **k: f
from depth_anything_3.model.dinov2.dinov2 import DinoV2  # noqa: E402
from depth_anything_3.model.dpt import DPT  # noqa: E402


class Net(nn.Module):
    def __init__(self):
        super().__init__()
        self.backbone = DinoV2(name='vitl', out_layers=[4, 11, 17, 23], alt_start=-1, qknorm_start=-1, rope_start=-1, cat_token=False)
        self.head = DPT(dim_in=1024, output_dim=1, features=256, out_channels=[256, 512, 1024, 1024])

    def forward(self, picture):
        features, _ = self.backbone(picture[:, None], cam_token=None, export_feat_layers=[], ref_view_strategy='first')
        found = self.head(features, SIDE, SIDE, patch_start_idx=0)
        depth, sky = found['depth'].reshape(1, SIDE, SIDE), found['sky'].reshape(1, SIDE, SIDE)
        return (1 - ((sky - .2) / .2).clamp(0, 1)) / depth.clamp(min=.02)


net = Net().eval()
net.load_state_dict({k.removeprefix('model.'): v for k, v in load_file(weights).items()})
picture = torch.randn(1, 3, SIDE, SIDE)
with torch.inference_mode():
    torch.onnx.export(net, (picture,), out, input_names=['picture'], output_names=['nearness'], opset_version=18, dynamo=True, external_data=False)
model = onnx.load(out)
del model.metadata_props[:]
for part in [model.graph, *model.graph.node]:  # notes about the computer it was made on
    del part.metadata_props[:]
    part.doc_string = ''
onnx.save(float16.convert_float_to_float16(model, keep_io_types=True, disable_shape_infer=True), out)
