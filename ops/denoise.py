"""Writes the denoising model the program downloads: NAFNet (MIT, megvii-research), width 32, trained on SIDD.

denoise.py <NAFNet-SIDD-width32.pth> <out.onnx>      needs torch, onnx and onnxconverter-common
"""
import sys

import onnx
import torch
from onnxconverter_common import float16
from torch import nn


class Norm(nn.Module):
    """Normalises over the channels. Written as the one operation ONNX Runtime is quick at."""
    def __init__(self, c):
        super().__init__()
        self.weight, self.bias = nn.Parameter(torch.ones(c)), nn.Parameter(torch.zeros(c))

    def forward(self, x):
        return nn.functional.layer_norm(x.permute(0, 2, 3, 1), self.weight.shape, self.weight, self.bias, 1e-6).permute(0, 3, 1, 2)


def gate(x):
    a, b = x.chunk(2, 1)
    return a * b


class Block(nn.Module):
    def __init__(self, c):
        super().__init__()
        self.conv1, self.conv2, self.conv3 = nn.Conv2d(c, 2 * c, 1), nn.Conv2d(2 * c, 2 * c, 3, padding=1, groups=2 * c), nn.Conv2d(c, c, 1)
        self.sca = nn.Sequential(nn.AdaptiveAvgPool2d(1), nn.Conv2d(c, c, 1))
        self.conv4, self.conv5, self.norm1, self.norm2 = nn.Conv2d(c, 2 * c, 1), nn.Conv2d(c, c, 1), Norm(c), Norm(c)
        self.beta, self.gamma = nn.Parameter(torch.zeros(1, c, 1, 1)), nn.Parameter(torch.zeros(1, c, 1, 1))

    def forward(self, x):
        y = gate(self.conv2(self.conv1(self.norm1(x))))
        x = x + self.conv3(y * self.sca(y)) * self.beta
        return x + self.conv5(gate(self.conv4(self.norm2(x)))) * self.gamma


class Net(nn.Module):
    def __init__(self, c=32, down=(2, 2, 4, 8), middle=12, up=(2, 2, 2, 2)):
        super().__init__()
        self.intro, self.ending = nn.Conv2d(3, c, 3, padding=1), nn.Conv2d(c, 3, 3, padding=1)
        self.encoders, self.downs, self.ups, self.decoders = (nn.ModuleList() for _ in range(4))
        for n in down:
            self.encoders.append(nn.Sequential(*[Block(c) for _ in range(n)]))
            self.downs.append(nn.Conv2d(c, 2 * c, 2, 2))
            c *= 2
        self.middle_blks = nn.Sequential(*[Block(c) for _ in range(middle)])
        for n in up:
            self.ups.append(nn.Sequential(nn.Conv2d(c, 2 * c, 1, bias=False), nn.PixelShuffle(2)))
            c //= 2
            self.decoders.append(nn.Sequential(*[Block(c) for _ in range(n)]))

    def forward(self, picture):
        x, kept = self.intro(picture), []
        for encoder, down in zip(self.encoders, self.downs):
            x = encoder(x)
            kept.append(x)
            x = down(x)
        x = self.middle_blks(x)
        for decoder, up, skip in zip(self.decoders, self.ups, reversed(kept)):
            x = decoder(up(x) + skip)
        return self.ending(x) + picture


if __name__ == '__main__':
    weights, out = sys.argv[1:3]
    net = Net().eval()
    net.load_state_dict(torch.load(weights, map_location='cpu', weights_only=True)['params'])
    torch.onnx.export(net, torch.zeros(1, 3, 512, 512), out, opset_version=17, input_names=['picture'], output_names=['clean'], dynamo=False)
    onnx.save(float16.convert_float_to_float16(onnx.load(out), keep_io_types=True), out.replace('.onnx', '_fp16.onnx'))
