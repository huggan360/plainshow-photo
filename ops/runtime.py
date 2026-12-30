"""Fetch the pinned ONNX Runtime into vendor/, checking its hash before unpacking."""
from pathlib import Path
import hashlib, io, shutil, sys, tarfile, urllib.request, zipfile
VERSION = '1.32.0'
FILES = {
    'linux': ('onnxruntime-linux-x64-1.32.0.tgz', 'bb169b7e374731730d2ae406fb39de7be4b315f413a9132efe896261c31bb503'),
    'win32': ('onnxruntime-win-x64-1.32.0.zip', 'aaa1d04fcf86bd31e84b90bc0cbde80e632bd0720dcc5d8ba05c4fe45c09d127'),
}
# Lets the models run on the graphics card with its usual driver. MIT.
CARD = {
    'linux': ('https://files.pythonhosted.org/packages/98/57/656e7b4071d754674fc9f749bcd9dc0229efc685b084ca71932a34d7cad4/onnxruntime_ep_webgpu-0.6.0-py3-none-manylinux_2_28_x86_64.whl', '791d991f2779ae23cdd273d4689413e798080cfa4b736012ec53da8cd14a7c79'),
    'win32': ('https://files.pythonhosted.org/packages/0e/12/25312b2220bdf969a6cdc937e0faad9d6456cadbd602e88bced36f1011af/onnxruntime_ep_webgpu-0.6.0-py3-none-win_amd64.whl', '00853e242f74f4b9072e1620bce9222547c2f988265eb674b5749680c8d62fb9'),
}
name, digest = FILES[sys.platform]
target = Path(__file__).resolve().parent.parent / 'vendor' / 'onnxruntime'
if (target / 'VERSION').is_file() and (target / 'VERSION').read_text() == VERSION + ' card':
    sys.exit()
data = urllib.request.urlopen(f'https://github.com/microsoft/onnxruntime/releases/download/v{VERSION}/{name}', timeout=300).read()
if hashlib.sha256(data).hexdigest() != digest:
    sys.exit('ONNX Runtime does not match its checksum')
fresh = target.with_name('onnxruntime-new')
shutil.rmtree(fresh, ignore_errors=True)
if name.endswith('.zip'):
    zipfile.ZipFile(io.BytesIO(data)).extractall(fresh)
else:
    tarfile.open(fileobj=io.BytesIO(data)).extractall(fresh, filter='data')
shutil.rmtree(target, ignore_errors=True)
next(fresh.iterdir()).rename(target)
fresh.rmdir()
address, digest = CARD[sys.platform]
data = urllib.request.urlopen(address, timeout=300).read()
if hashlib.sha256(data).hexdigest() != digest:
    sys.exit('The graphics card plugin does not match its checksum')
with zipfile.ZipFile(io.BytesIO(data)) as archive:
    for item in archive.namelist():
        if item.endswith(('.dll', '.so')):
            (target / 'lib' / Path(item).name).write_bytes(archive.read(item))
        elif item.endswith('ThirdPartyNotices.txt'):
            (target / 'webgpu-notices.txt').write_bytes(archive.read(item))
(target / 'VERSION').write_text(VERSION + ' card')
