#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
亚马逊取消单清理（每日机制）— 2026-12-12 KK 定
================================================
逻辑：用 SP-API LastUpdatedAfter 拉最近 N 天"状态变更过"的订单，
      筛出 OrderStatus=Canceled 的，与库里 order_records 交叉，
      把【SP 确认取消 + 库里仍在】的行删除。

为什么用 LastUpdatedAfter 而不是 CreatedAfter：
  订单是"先写入、后取消"的，创建时间早就过了；只有按"最后更新时间"
  才能抓到刚被取消的单。这是"简化版"——只处理最近新发生的取消，
  历史遗留的取消单不在此脚本范围（需单独一次性清理）。

安全设计：
- 默认 dry-run，只列待删清单，绝不写库；加 --apply 才真删。
- 删除前把待删整行备份到 scripts/backup/cancel_deleted_*.json。
- 只删 platform=amazon 且 order_no 精确匹配的行。
- 幂等：删过的库里没有，重复跑安全。

用法：
  python amz_cancel_sweep.py                 # 干跑，列待删清单（默认回看2天）
  python amz_cancel_sweep.py --days 7        # 回看7天
  python amz_cancel_sweep.py --apply         # 真删（先备份）
"""
import json, os, sys, time, urllib.request, urllib.parse, urllib.error
from datetime import datetime, timezone, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))


def _load_cred(name, cloud_name):
    """本地用 ~/.kinzon-ops/<name>；云端没有该目录时回退到脚本同目录（/opt/kinzon/amz/<cloud_name>）。"""
    p = os.path.expanduser(f"~/.kinzon-ops/{name}")
    if not os.path.exists(p):
        p = os.path.join(HERE, cloud_name)
    return json.load(open(p, encoding="utf-8"))


SP = _load_cred("spapi-amz.json", "spapi.json")
WC = _load_cred("west-service.json", "west.json")
DBURL, DBKEY = WC['url'], WC['secret_key']
APPLY = '--apply' in sys.argv
DAYS = 2
if '--days' in sys.argv:
    try:
        DAYS = int(sys.argv[sys.argv.index('--days') + 1])
    except (ValueError, IndexError):
        pass

MPS = ','.join([
    'A13V1IB3VIYZZH', 'A1PA6795UKMFR9', 'A1RKKUPIHCS9HS', 'A1F83G8C2ARO7P',
    'A28Y8JA1I2TE6D', 'A1VVOBUMQSU5E4', 'A1805ZO7LKJNHU', 'A38BA8D4HGXHRA',
    'A2Y0C3FJIEW7ZC', 'A1C69MZG24P8HD', 'A1FXNO2W5Y3ZWI',
])


def db(path, method='GET', body=None):
    data = json.dumps(body).encode() if body is not None else None
    h = {'apikey': DBKEY, 'Authorization': 'Bearer ' + DBKEY, 'Content-Type': 'application/json'}
    req = urllib.request.Request(DBURL + path, data=data, method=method, headers=h)
    return json.loads(urllib.request.urlopen(req, timeout=120).read().decode())


def get_token():
    d = urllib.parse.urlencode({
        'grant_type': 'refresh_token', 'refresh_token': SP['refresh_token'],
        'client_id': SP['client_id'], 'client_secret': SP['client_secret'],
    }).encode()
    req = urllib.request.Request('https://api.amazon.com/auth/o2/token', data=d,
                                 headers={'Content-Type': 'application/x-www-form-urlencoded'})
    return json.loads(urllib.request.urlopen(req, timeout=30).read().decode())['access_token']


def sp(path, token, params=None, _retry=0):
    url = 'https://sellingpartnerapi-eu.amazon.com' + path
    if params:
        url += '?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={
        'x-amz-access-token': token, 'User-Agent': 'kinzon-cancel-sweep/1.0'})
    time.sleep(0.3)  # 全局限速
    try:
        return json.loads(urllib.request.urlopen(req, timeout=60).read().decode())
    except urllib.error.HTTPError as e:
        if e.code in (429, 500, 502, 503, 504) and _retry < 5:
            time.sleep(2 ** _retry)
            return sp(path, token, params, _retry + 1)
        raise


def fetch_canceled(token, since):
    """拉最近状态变更的订单，返回【本地核验 OrderStatus=Canceled】的订单集合。

    关键教训(2026-12-12)：SP-API 的 /orders/v0/orders 在带 LastUpdatedAfter 时，
    OrderStatus=Canceled 服务端过滤不生效（抽查8单全是 Shipped）。
    因此绝不能信任服务端过滤，必须拿回 Orders 后在本地逐单看 OrderStatus 字段。
    """
    base = {'MarketplaceIds': MPS, 'LastUpdatedAfter': since, 'MaxResultsPerPage': 100}
    orders = []
    nxt = None
    while True:
        p = dict(base) if not nxt else {'NextToken': nxt, 'MarketplaceIds': MPS}
        r = sp('/orders/v0/orders', token, p)
        pay = r.get('payload', {})
        batch = pay.get('Orders', [])
        orders += batch
        nxt = pay.get('NextToken')
        if not nxt:
            break
    from collections import Counter
    print('  拉到最近变更订单', len(orders), '单, 状态分布:',
          dict(Counter(o.get('OrderStatus') for o in orders)))
    # 只认本地核验的 Canceled
    return set(o['AmazonOrderId'] for o in orders if o.get('OrderStatus') == 'Canceled')


def load_db_orders():
    """分页拉库里所有 amazon 订单（Supabase REST 无严格配额）。"""
    out = {}
    for off in range(0, 20000, 1000):
        rows = db('/rest/v1/order_records?select=order_no,order_date,product,qty,revenue_ttc,'
                  'gross_profit,landed_cost,store,region&platform=eq.amazon'
                  f'&order=order_date.desc&offset={off}&limit=1000')
        for r in rows:
            if r.get('order_no'):
                out[r['order_no']] = r
        if len(rows) < 1000:
            break
    return out


def main():
    token = get_token()
    since = (datetime.now(timezone.utc) - timedelta(days=DAYS)).strftime('%Y-%m-%dT%H:%M:%SZ')
    print(f'== 取消单清理 | 回看{DAYS}天 | LastUpdatedAfter={since} ==')

    canceled = fetch_canceled(token, since)
    print(f'SP-API 最近变更的取消单: {len(canceled)} 个')
    if not canceled:
        print('无取消单，结束。')
        return

    dborders = load_db_orders()
    print(f'库里 amazon 订单: {len(dborders)} 单')
    targets = [dborders[o] for o in canceled if o in dborders]
    on_sp_not_db = len(canceled) - len(targets)  # 取消但库里本就没有（脚本跳过写入，正常）
    print(f'其中【取消但库里仍在 → 待删】: {len(targets)} 单')
    print(f'取消但库里本就没有（无需处理）: {on_sp_not_db} 单')

    if not targets:
        print('库里无残留取消单，结束。')
        return

    print('\n待删清单:')
    for r in targets:
        print(f"  {r.get('order_date')} {r['order_no']} {str(r.get('product') or '')[:24]} "
              f"Qty{r.get('qty')} 收入¥{r.get('revenue_ttc')} 毛利¥{r.get('gross_profit')}")

    # 备份整行
    os.makedirs(os.path.join(HERE, 'backup'), exist_ok=True)
    bf = os.path.join(HERE, 'backup', f'cancel_deleted_{datetime.now().strftime("%Y%m%d_%H%M%S")}.json')
    with open(bf, 'w', encoding='utf-8') as f:
        json.dump({'deleted_at': datetime.now().isoformat(), 'lookback_days': DAYS,
                   'since': since, 'count': len(targets), 'rows': targets},
                  f, ensure_ascii=False, indent=2)
    print(f'\n备份已写: {bf}')

    if not APPLY:
        print('\n[DRY-RUN] 未删除任何数据。确认无误后加 --apply 执行。')
        return

    ok = 0
    for r in targets:
        oid = r['order_no']
        path = '/rest/v1/order_records?order_no=eq.' + urllib.parse.quote(oid) + '&platform=eq.amazon'
        data = None
        h = {'apikey': DBKEY, 'Authorization': 'Bearer ' + DBKEY, 'Content-Type': 'application/json'}
        req = urllib.request.Request(DBURL + path, data=data, method='DELETE', headers=h)
        try:
            resp = urllib.request.urlopen(req, timeout=60)
            resp.read()  # DELETE 成功返回空 body，不解析 JSON
            ok += 1
        except urllib.error.HTTPError as e:
            # 404 = 已被删，视为成功
            if e.code == 404:
                ok += 1
            else:
                print('  删除失败', oid, e.code, e.read().decode()[:200])
    print(f'\n删除完成: {ok}/{len(targets)} 单已从库里移除')


if __name__ == '__main__':
    main()
