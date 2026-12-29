"""Fetch the pinned ONNX Runtime into vendor/, checking its hash before unpacking."""
from pathlib import Path
import hashlib, io, shutil, sys, tarfile, urllib.request, zipfile
VERSION = '1.32.0'
FILES = {
    'linux': ('onnxruntime-linux-x64-1.32.0.tgz', 'bb169b7e374731730d2ae406fb39de7be4b315f413a9132efe896261c31bb503'),
    'win32': ('onnxruntime-win-x64-1.32.0.zip', 'aaa1d04fcf86bd31e84b90bc0cbde80e632bd0720dcc5d8ba05c4fe45c09d127'),
}
name, digest = FILES[sys.platform]
target = Path(__file__).resolve().parent.parent / 'vendor' / 'onnxruntime'
if (target / 'VERSION').is_file() and (target / 'VERSION').read_text() == VERSION:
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
(target / 'VERSION').write_text(VERSION)
