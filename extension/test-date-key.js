/**
 * 前哨检查日期基准回归测试。
 * checkinDays 的键按本地时区生成，查询键也必须用本地日期；
 * 否则本地 06:24 而服务端仍是前一天时，会误命中昨天的入账记录。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const js = fs.readFileSync(path.join(__dirname, 'background.js'), 'utf8');
const a = js.indexOf('const keyOf = (dt) =>');
const b = js.indexOf('out.serverDate = d.system_date || null;', a);
if (a < 0 || b < 0) {
  console.error('找不到日期键判定锚点，测试失效');
  process.exit(1);
}
const snippet = js.slice(a, js.indexOf('\n', b) + 1);

const TS_1203 = 1764700000000;
const TS_1204 = 1764786400000;

function snapshot({ systemDate, history, earned }) {
  class MockDate {
    constructor(v) {
      if (v === undefined) {
        this.p = { y: 2026, m: 12, d: 4 };
      } else if (Number(v) === TS_1203) {
        this.p = { y: 2026, m: 12, d: 3 };
      } else if (Number(v) === TS_1204) {
        this.p = { y: 2026, m: 12, d: 4 };
      } else {
        this.p = { y: 1970, m: 1, d: 1 };
      }
    }
    getFullYear() { return this.p.y; }
    getMonth() { return this.p.m - 1; }
    getDate() { return this.p.d; }
  }
  const sandbox = {
    Date: MockDate,
    String, Number, Boolean, Object, Array,
    parseInt, parseFloat, isNaN,
    out: {},
    d: { system_date: systemDate },
    pd: { history: history || [], earned: earned || null }
  };
  vm.createContext(sandbox);
  vm.runInContext(snippet, sandbox);
  return sandbox.out;
}

const rows = [];
let pass = 0;
let total = 0;
function check(name, cond, extra) {
  total++;
  if (cond) pass++;
  rows.push(`${cond ? '[OK  ]' : '[FAIL]'} ${name}${cond ? '' : '  → ' + (extra || '')}`);
}

const h1203 = { business: 'checkin', time: TS_1203, change: 2 };
const h1204 = { business: 'checkin', time: TS_1204, change: 9 };

const s1 = snapshot({ systemDate: '2026-12-03', history: [h1203] });
check('跨日：服务端日期为 12-03、本地 12-04、仅昨天有记录时不判今日已签',
  s1.todayKey === '2026-12-4' && s1.alreadyToday === false && s1.todayPoints == null,
  JSON.stringify({ key: s1.todayKey, already: s1.alreadyToday, pts: s1.todayPoints }));
check('跨日：仍保留服务端/本地日期不一致的诊断标记',
  s1.dayMismatch === true && s1.serverDay === '2026-12-3' && s1.localTodayKey === '2026-12-4',
  JSON.stringify({ mismatch: s1.dayMismatch, server: s1.serverDay, local: s1.localTodayKey }));
check('跨日：昨天入账仍记入 checkinDays（供日历展示）',
  s1.checkinDays['2026-12-3'] === 2,
  JSON.stringify(s1.checkinDays));

const s2 = snapshot({ systemDate: '2026-12-03', history: [h1203, h1204] });
check('跨日：今天有记录时正确判定今日已签',
  s2.alreadyToday === true && s2.todayPoints === 9,
  JSON.stringify({ already: s2.alreadyToday, pts: s2.todayPoints }));

const s3 = snapshot({ systemDate: null, history: [h1204] });
check('服务端日期缺失时回退本地日期仍可判定',
  s3.todayKey === '2026-12-4' && s3.alreadyToday === true && s3.dayMismatch === false,
  JSON.stringify({ key: s3.todayKey, already: s3.alreadyToday, mismatch: s3.dayMismatch }));

const s4 = snapshot({ systemDate: '2026-12-04', history: [h1203] });
check('服务端与本地日期一致时不误判昨天记录',
  s4.alreadyToday === false && s4.dayMismatch === false,
  JSON.stringify({ already: s4.alreadyToday, mismatch: s4.dayMismatch }));

const s5 = snapshot({ systemDate: '2026-12-03', earned: { '2026-12-4': 5 } });
check('earned 字典兜底按同一日期基准判定',
  s5.alreadyToday === true && s5.todayPoints === 5,
  JSON.stringify({ already: s5.alreadyToday, pts: s5.todayPoints }));

const s6 = snapshot({ systemDate: '2026-12-03', history: [] });
check('无签到记录时不判今日已签',
  s6.alreadyToday === false && s6.todayPoints == null,
  JSON.stringify({ already: s6.alreadyToday, pts: s6.todayPoints }));

check('源码查询键使用本地日期', /const todayKey = localToday;/.test(js));
check('源码不再用服务端日期作为查询键', !/const todayKey = serverDay \|\| localToday/.test(js));

console.log('=== 前哨日期基准测试 ===\n');
rows.forEach((l) => console.log('  ' + l));
console.log(`\n${pass}/${total} 通过`);
process.exit(pass === total ? 0 : 1);
