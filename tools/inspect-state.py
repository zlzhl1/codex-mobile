import sqlite3,json
import sys
sys.stdout.reconfigure(encoding='utf-8')
from pathlib import Path
home=Path.home()/'.codex'
for name in ['.codex-global-state.sqlite','state_5.sqlite']:
    conn=sqlite3.connect((home/name).as_uri()+'?mode=ro',uri=True)
    tables=[r[0] for r in conn.execute("select name from sqlite_master where type='table'")]
    print(json.dumps({'file':name,'tables':tables},ensure_ascii=False))
    if name=='.codex-global-state.sqlite':
        rows=list(conn.execute("select scope,key,length(value) from settings where key in ('local-projects','thread-project-assignments','project-order','projectless-thread-ids','app-server-project-id-by-legacy-project-id-by-host')"))
        print(json.dumps({'settings':rows},ensure_ascii=False))
        for scope,key,value in conn.execute("select scope,key,value from settings where key in ('local-projects','thread-project-assignments')"):
            parsed=json.loads(value)
            print(json.dumps({'scope':scope,'key':key,'count':len(parsed),'current':parsed.get('01a2201b-6adc-71f3-a6a9-05ceeee24399'),'names':[p.get('name') for p in parsed.values()] if key=='local-projects' else None},ensure_ascii=False))
    for table in tables:
        if table in ['sqlite_sequence','_sqlx_migrations']:continue
        if name=='.codex-global-state.sqlite' or 'project' in table or table=='threads':
            columns=[r[1] for r in conn.execute('pragma table_info("'+table+'")')]
            print(json.dumps({'table':table,'columns':columns},ensure_ascii=False))
    if name=='state_5.sqlite':
        columns=[r[1] for r in conn.execute('pragma table_info(threads)')]
        selected=[c for c in ['id','project_id','cwd'] if c in columns]
        print(json.dumps({'thread':list(conn.execute('select '+','.join(selected)+" from threads where id='01a2201b-6adc-71f3-a6a9-05ceeee24399'"))},ensure_ascii=False))
    conn.close()
state=json.loads((home/'.codex-global-state.json').read_text(encoding='utf8'))
print(json.dumps({'json_assignment':state.get('thread-project-assignments',{}).get('01a2201b-6adc-71f3-a6a9-05ceeee24399')},ensure_ascii=False))
