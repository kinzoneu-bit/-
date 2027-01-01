"""52周历史回补（KK 2027-01-01）：CSV rid -> REUSE 秒拉；缺 rid 的周 -> NEW 走 API 新建。
先入队全部周次，再就地排干一轮（REUSE 下载入库 / NEW 创建报表请求），
剩余 IN_QUEUE 由 15 分钟 cron 自动收尾。"""
import csv, pathlib, datetime as dt, os, sys, time
from worker import process, domains, psycopg

def main():
    rows = list(csv.DictReader(pathlib.Path(__file__).with_name('历史周报清单.csv').open(encoding='utf-8-sig')))
    rid_map = {}
    for r in rows:
        w = dt.date.fromisoformat(r['week'])
        if w.weekday() != 6 or not r['rid'].isdecimal():
            continue
        rid_map[(r['site'], w)] = r['rid']
    # 最新可拉周 = 2026-12-20（brand analytics 有 ~10 天延迟，与 tick.scheduled_week 一致）；往前 52 周
    latest = dt.date(2026, 12, 20)
    weeks = [latest - dt.timedelta(weeks=i) for i in range(52)]
    # CSV 里比 52 周更早的周（2025-12-14/21/28）有现成报表 ID，顺手带上
    extra = sorted({w for (_, w) in rid_map if w < weeks[-1]})
    allw = sorted(set(weeks) | set(extra), reverse=True)
    with psycopg.connect(os.environ['ABA_DSN'], autocommit=True) as db:
        have = set(db.execute('select site,week_start from aba.jobs').fetchall())
        ins = reuse = newk = 0
        for site in domains:
            if not db.execute('select 1 from aba.request_terms where site=%s limit 1', (site,)).fetchone():
                print(site, 'no request_terms, skip'); continue
            for w in allw:
                if (site, w) in have:
                    continue
                rid = rid_map.get((site, w))
                if rid:
                    db.execute("insert into aba.jobs(site,week_start,report_id,state) values(%s,%s,%s,'REUSE') on conflict do nothing", (site, w, rid))
                    reuse += 1
                else:
                    db.execute("insert into aba.jobs(site,week_start,state) values(%s,%s,'NEW') on conflict do nothing", (site, w))
                    newk += 1
                ins += 1
        print('ensured jobs:', ins, '(REUSE', reuse, '/ NEW', newk, ')')
        # 第一轮：REUSE 优先（报表已存在，下载即入库），再创建 NEW 的报表请求
        for state in ('REUSE', 'NEW'):
            todo = db.execute("select site,week_start from aba.jobs where state=%s order by week_start desc", (state,)).fetchall()
            print('drain', state, len(todo), flush=True)
            for site, w in todo:
                try:
                    process(db, site, w)
                    cur = db.execute('select state from aba.jobs where site=%s and week_start=%s', (site, w)).fetchone()[0]
                    print(site, w, '->', cur, flush=True)
                except Exception as e:
                    print(site, w, 'ERR', type(e).__name__, flush=True)
                time.sleep(4)

if __name__ == '__main__':
    main()
