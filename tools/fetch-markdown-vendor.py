import base64,hashlib,io,json,tarfile,urllib.request
from pathlib import Path
root=Path(__file__).resolve().parent.parent
destination=root/'vendor'/'markdown-it'
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
with opener.open('https://registry.npmjs.org/markdown-it/15.0.3',timeout=15) as response:
    metadata=json.load(response)
url=metadata['dist']['tarball']
if not url.startswith('https://registry.npmjs.org/markdown-it/-/'):
    raise RuntimeError('Unexpected package source')
with opener.open(url,timeout=20) as response:
    archive=response.read(5*1024*1024)
integrity=metadata['dist'].get('integrity','')
algorithm,expected=integrity.split('-',1)
if algorithm!='sha512' or base64.b64encode(hashlib.sha512(archive).digest()).decode()!=expected:
    raise RuntimeError('Package integrity verification failed')
with tarfile.open(fileobj=io.BytesIO(archive),mode='r:gz') as package:
    candidates=['package/dist/browser/markdown-it.umd.min.js','package/dist/markdown-it.min.js','package/dist/markdown-it.umd.min.js','package/dist/markdown-it.js','package/dist/markdown-it.umd.js']
    source=next((name for name in candidates if name in package.getnames()),None)
    if source is None:raise RuntimeError('No browser bundle in '+metadata['version']+': '+repr([n for n in package.getnames() if n.startswith('package/dist/')][:25]))
    destination.mkdir(parents=True,exist_ok=True)
    for name,output in [(source,'markdown-it.min.js'),('package/LICENSE','LICENSE'),('package/package.json','package.json')]:
        item=package.extractfile(name)
        if item is None:raise RuntimeError('Missing '+name)
        (destination/output).write_bytes(item.read())
(destination/'source.json').write_text(json.dumps({'name':metadata['name'],'version':metadata['version'],'tarball':url,'integrity':integrity},indent=2),encoding='utf8')
print('Vendored official markdown-it '+metadata['version']+' browser bundle; integrity verified.')
