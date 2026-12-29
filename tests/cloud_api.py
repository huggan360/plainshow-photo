"""Checks the Cloud extension over HTTP on a throwaway Cloud:
cloud_api.py <address> <user> <password> <second user> <password>"""
import base64, json, struct, sys, threading, urllib.error, urllib.request, zlib
base, alice, apass, bob, bpass = sys.argv[1:6]
A, B = (alice, apass), (bob, bpass)

def call(who, method, path, body=None, kind='application/json', headers={}):
    data = json.dumps(body).encode() if kind == 'application/json' and body is not None else body
    h = {'OCS-APIRequest': 'true', **headers}
    if who: h['Authorization'] = 'Basic ' + base64.b64encode(':'.join(who).encode()).decode()
    if data is not None: h['Content-Type'] = kind
    try:
        with urllib.request.urlopen(urllib.request.Request(base + path, data, h, method=method), timeout=30) as r: status, raw, got = r.status, r.read(), r.headers
    except urllib.error.HTTPError as e: status, raw, got = e.code, e.read(), e.headers
    try: return status, json.loads(raw), got
    except ValueError: return status, raw, got
def png():
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 8, 8, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress((b'\0' + b'\x80\x40\x20' * 8) * 8)) + chunk(b'IEND', b'')
def upload(who, name):
    status, _, h = call(who, 'PUT', f'/remote.php/dav/files/{who[0]}/{name}', png(), 'image/png'); assert status in (201, 204), status
    return int(h['OC-FileId'][:8])
failed = 0
def check(name, ok, seen=''):
    global failed; failed += not ok; print('ok  ' if ok else 'FAIL', name, '' if ok else str(seen)[:300])
P = '/index.php/apps/plainshow_photo/api'; W = '/index.php/apps/plainshow/api/web'
recipe = lambda n: json.dumps({'version': 1, 'settings': {'exposure': n}, 'masks': {}})
jpeg = b'\xff\xd8\xff\xe0' + b'test' * 20

f = upload(A, 'edit-test.png'); E = f'{P}/edits/{f}'
s, r, _ = call(A, 'GET', E); check('a new photo has no edits', s == 200 and r['revision'] == 0 and r['recipe'] is None and r['writable'], (s, r))
s, r, _ = call(A, 'PUT', E, {'recipe': recipe(1), 'base': 0}); check('first save', (s, r) == (200, {'revision': 1}), (s, r))
s, r, _ = call(A, 'GET', E); check('comes back the same, {} stays {}', r['recipe'] == json.loads(recipe(1)), r)
s, r, _ = call(A, 'PUT', E, {'recipe': recipe(2), 'base': 0}); check('a late first save gets the newest edits', s == 409 and r['revision'] == 1 and r['recipe']['settings']['exposure'] == 1, (s, r))
got = []
def race(n): got.append(call(A, 'PUT', E, {'recipe': recipe(n), 'base': 1})[0])
ts = [threading.Thread(target=race, args=(n,)) for n in range(4)]; [t.start() for t in ts]; [t.join() for t in ts]
check('of four devices saving at once one wins', sorted(got) == [200, 409, 409, 409], got)
for name, bad in (('text', 'hello'), ('a list', '[]'), ('no masks', '{"settings":{}}')): check('refuses ' + name, call(A, 'PUT', E, {'recipe': bad, 'base': 2})[0] == 403)
s, r, _ = call(A, 'PUT', f'{E}/preview/1', jpeg, 'image/jpeg'); check('a late preview is dropped', s == 200 and r == {'kept': False}, (s, r))
check('no preview yet', call(A, 'GET', E + '/preview')[0] == 404)
s, r, _ = call(A, 'PUT', f'{E}/preview/2', jpeg, 'image/jpeg'); check('preview kept', r == {'kept': True}, (s, r))
s, r, h = call(A, 'GET', E + '/preview'); check('preview comes back', r == jpeg and h['Content-Type'].startswith('image/jpeg'), (s, r))
check('refuses a page as preview', call(A, 'PUT', f'{E}/preview/2', b'<script>', 'image/jpeg')[0] == 403)
check('mask kept', call(A, 'PUT', E + '/masks/ab-1', png(), 'image/png')[0] == 200 and call(A, 'GET', E + '/masks/ab-1')[1] == png())
check('refuses odd mask names', call(A, 'PUT', E + '/masks/..%2Fpreview', png(), 'image/png')[0] != 200 and call(A, 'PUT', E + '/masks/A.b', png(), 'image/png')[0] == 403)

check('signed out sees nothing', call(None, 'GET', E)[0] in (401, 303))
for m, path, body in (('GET', E, None), ('PUT', E, {'recipe': recipe(9), 'base': 2}), ('GET', E + '/preview', None), ('GET', E + '/masks/ab-1', None)): check(f'a stranger may not {m} {path[len(E):] or "edits"}', call(B, m, path, body)[0] == 403)
check('a stranger learns nothing from states', call(B, 'POST', P + '/states', {'ids': [f]})[1] == {})
check('own states', call(A, 'POST', P + '/states', {'ids': [f, 999999]})[1] == {str(f): {'revision': 2, 'preview': 2}})
s, album, _ = call(A, 'POST', W + '/albums', {'name': 'Edit test'}); aid = album['id']
call(A, 'POST', f'{W}/albums/{aid}/photos', {'ids': [f]}); s, r, _ = call(A, 'POST', f'{W}/albums/{aid}/people', {'person': bob}); check('album shared', s == 200, (s, r))
s, r, _ = call(B, 'GET', f'{E}?album={aid}'); check('a shared album shows edits, read only', s == 200 and r['revision'] == 2 and r['writable'] is False, (s, r))
check('its preview too', call(B, 'GET', f'{E}/preview?album={aid}')[1] == jpeg)
check('but not saving', call(B, 'PUT', f'{E}?album={aid}', {'recipe': recipe(9), 'base': 2, 'album': aid})[0] == 403)
call(A, 'POST', f'{W}/albums/{aid}/people', {'person': bob, 'on': False}); check('stops when no longer shared', call(B, 'GET', f'{E}?album={aid}')[0] == 403)
call(A, 'DELETE', f'{W}/albums/{aid}')
s, r, _ = call(A, 'GET', P + '/folders/0'); check('own folders and photos', s == 200 and any(p['id'] == f for p in r['photos']) and r['folders'], (s, r))
s, r, _ = call(A, 'GET', f"{P}/folders/{r['folders'][0]['id']}"); check('into a folder', s == 200 and 'photos' in r, (s, r))
top = call(A, 'GET', P + '/folders/0')[1]['folders'][0]['id']; check('a stranger may not list it', call(B, 'GET', f'{P}/folders/{top}')[0] == 403); check('a photo is no folder', call(A, 'GET', f'{P}/folders/{f}')[0] == 403)

D = f'/remote.php/dav/files/{alice}/'
s, _, _ = call(A, 'MOVE', D + 'edit-test.png', None, headers={'Destination': base + D + 'renamed.png'}); check('renaming keeps edits', s == 201 and call(A, 'GET', E)[1]['revision'] == 2, s)
call(A, 'DELETE', D + 'renamed.png'); T = f'/remote.php/dav/trashbin/{alice}'
s, r, _ = call(A, 'PROPFIND', T + '/trash', None, headers={'Depth': '1'}); import re
item = [x for x in re.findall(r'<d:href>([^<]+)</d:href>', r.decode()) if 'renamed.png' in x][-1]
s, _, _ = call(A, 'MOVE', item, None, headers={'Destination': f'{base}{T}/restore/renamed.png'}); check('back from the trash with edits', s == 201 and call(A, 'GET', E)[1]['revision'] == 2, s)
call(A, 'DELETE', D + 'renamed.png'); s, r, _ = call(A, 'PROPFIND', T + '/trash', None, headers={'Depth': '1'})
for x in re.findall(r'<d:href>([^<]+)</d:href>', r.decode()):
    if 'renamed.png' in x: call(A, 'DELETE', x)
print('file', f); print(failed, 'failed'); sys.exit(failed > 0)
