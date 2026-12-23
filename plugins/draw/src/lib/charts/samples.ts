// A believable table for every chart type, and random numbers in a range for whatever table is there.
import { createRandom } from '../random';
import { guessRoles, parseNumber, type Roles, type Table } from './table';
import { typeOf, type ChartId } from './types';

const t = (text: string): Table => {
  const rows = text.split('\n').map((l) => l.split('|').map((c) => c.trim()));
  return { head: rows[0], rows: rows.slice(1) };
};

const MONTHLY = t(`Month|Revenue|Costs|Profit
Jan|42|31|11
Feb|48|33|15
Mar|45|32|13
Apr|56|36|20
May|61|38|23
Jun|58|39|19
Jul|67|41|26
Aug|74|43|31`);

const CHANNELS = t(`Channel|Visits
Search|4820
Direct|3140
Social|1960
Email|1420
Referral|880`);

/** Response times that bunch around 200 with a tail, so the shape of a histogram has something to show. */
const TIMES = [142, 168, 171, 175, 183, 186, 188, 191, 194, 197, 198, 201, 203, 204, 206, 209, 211, 212, 214, 217, 219, 221, 224, 226, 228, 231, 235, 238, 241, 246, 249, 252, 258, 263, 271, 278, 286, 295, 304, 318, 331, 352, 384, 421, 176, 193, 207, 215, 222, 233, 244, 256, 267, 199, 208, 218, 229, 237, 189, 210];

const SAMPLES: Record<ChartId, Table> = {
  column: t(`Month|Orders
Jan|320
Feb|410
Mar|385
Apr|460
May|530
Jun|495
Jul|580`),
  bar: t(`Language|Learners
Spanish|1840
French|1210
Japanese|960
German|730
Korean|690
Italian|480`),
  grouped: t(`Quarter|2023|2024|2025
Q1|210|248|296
Q2|238|281|322
Q3|225|274|341
Q4|287|332|398`),
  stacked: t(`Quarter|Starter|Team|Business
Q1 25|86|54|32
Q2 25|92|68|41
Q3 25|97|81|58
Q4 25|104|96|79
Q1 26|108|112|97`),
  percent: t(`Team|Strongly agree|Agree|Neutral|Disagree
Design|46|34|12|8
Engineering|32|41|18|9
Support|24|38|22|16
Sales|38|29|21|12`),
  combined: t(`Month|Revenue|Margin
Jan|$42k|24%
Feb|$48k|27%
Mar|$45k|25%
Apr|$56k|31%
May|$61k|33%
Jun|$58k|30%
Jul|$67k|36%`),
  lollipop: t(`City|Rainy days
Bergen|231
Glasgow|170
Hamburg|129
Milan|85
Madrid|59
Athens|43`),
  dumbbell: t(`Step|Before|After
Sign up|48|71
Verify email|55|82
Create project|34|52
Invite a teammate|18|39
First export|27|44`),
  radar: t(`Skill|Research team|Product team
Research|4.5|3
Interaction|4|3.5
Visual design|3|4.5
Prototyping|3.5|4
Writing|4|2.5
Code|2|4`),
  progress: t(`Goal|Raised|Out of
New playground|18400|20000
Library roof|42500|60000
Music room|9600|16000
School garden|2100|7500`),
  bullet: t(`Region|Sales|Target
North|284|260
South|212|240
East|176|170
West|248|290
Online|330|300`),
  line: MONTHLY,
  smooth: t(`Hour|Weekday|Weekend
00:00|18|32
03:00|9|21
06:00|34|14
09:00|82|31
12:00|76|58
15:00|88|66
18:00|71|73
21:00|45|61
24:00|20|38`),
  step: t(`Month|Standard|Premium
Jan|4.5|6
Feb|4.5|6
Mar|4.75|6
Apr|4.75|6.5
May|5|6.5
Jun|5|6.5
Jul|5|7
Aug|4.75|7
Sep|4.75|6.75
Oct|4.5|6.75`),
  area: t(`Week|Sessions
W1|1240
W2|1380
W3|1310
W4|1620
W5|1790
W6|1710
W7|1980
W8|2140
W9|2060
W10|2380`),
  stackedArea: t(`Year|Solar|Wind|Hydro|Gas
2018|24|48|62|96
2019|33|57|63|92
2020|46|66|61|84
2021|61|74|58|81
2022|82|88|55|70
2023|108|101|57|58
2024|137|118|56|47`),
  sparkline: t(`Day|Visitors|Sign-ups|Refunds
Mon|1240|48|9
Tue|1310|52|7
Wed|1290|61|8
Thu|1420|58|5
Fri|1530|72|6
Sat|1180|64|4
Sun|1090|55|4
Mon|1460|79|5
Tue|1580|83|3
Wed|1640|88|4`),
  candlestick: t(`Date|Open|High|Low|Close
2 Jun|102.4|105.1|101.2|104.3
3 Jun|104.3|106.8|103.9|106.1
4 Jun|106.1|106.9|103.4|103.8
5 Jun|103.8|104.6|100.7|101.5
6 Jun|101.5|104.2|101.1|103.9
9 Jun|103.9|108.3|103.6|107.7
10 Jun|107.7|109.4|106.5|108.9
11 Jun|108.9|110.2|107.1|107.4
12 Jun|107.4|108.1|104.8|105.6
13 Jun|105.6|107.9|105.2|107.2
16 Jun|107.2|111.3|106.9|110.8
17 Jun|110.8|112.6|109.7|112.1
18 Jun|112.1|112.9|109.3|110.1
19 Jun|110.1|113.8|109.8|113.2`),
  pie: CHANNELS,
  donut: t(`Category|Spent
Housing|$1240
Food|$520
Transport|$310
Savings|$450
Leisure|$230`),
  halfDonut: t(`Section|Seats
Stalls|412
Circle|268
Balcony|190
Boxes|48`),
  gauge: t(`Measure|Score
Performance|87`),
  polar: t(`Direction|Hours of wind
North|310
North-east|180
East|140
South-east|220
South|390
South-west|560
West|480
North-west|340`),
  treemap: t(`Folder|Size (GB)|Type
Raw footage|184|Video
Exports|76|Video
Proxies|41|Video
Photos|92|Images
Icons|12|Images
Textures|38|Images
Voice|27|Audio
Music|46|Audio
Briefs|9|Documents
Decks|21|Documents`),
  scatter: t(`Flat|Size (m²)|Rent|Area
A|28|720|Centre
B|34|810|Centre
C|41|960|Centre
D|48|1080|Centre
E|55|1240|Centre
F|63|1330|Centre
G|72|1560|Centre
H|32|590|Suburb
I|39|640|Suburb
J|46|730|Suburb
K|54|820|Suburb
L|61|870|Suburb
M|70|990|Suburb
N|78|1060|Suburb
O|86|1190|Suburb
P|95|1240|Suburb`),
  bubble: t(`City|Average rent|Life satisfaction|People (M)|Region
Vienna|890|7.8|2.0|Central
Zurich|1870|7.9|1.4|Central
Lisbon|990|6.1|2.9|South
Madrid|1080|6.9|6.7|South
Milan|1240|6.5|4.3|South
Oslo|1390|7.6|1.1|North
Stockholm|1010|7.4|2.4|North
Warsaw|780|6.3|3.1|Central
Athens|610|5.7|3.2|South`),
  histogram: { head: ['Response time (ms)'], rows: TIMES.map((v) => [String(v)]) },
  box: t(`Mon|Tue|Wed|Thu|Fri
12|18|15|21|9
15|22|17|24|11
16|24|18|26|12
18|25|20|29|14
19|27|21|31|15
21|28|23|33|16
22|31|24|34|18
24|33|26|37|19
27|36|29|41|22
31|41|33|46|25
44|43|35|62|27`),
  heatmap: t(`Day|8|10|12|14|16|18|20
Mon|12|34|41|38|45|29|14
Tue|15|38|46|42|51|33|16
Wed|18|41|52|47|55|36|19
Thu|16|39|49|45|58|41|22
Fri|14|33|44|36|39|48|31
Sat|6|18|27|31|34|42|38
Sun|4|12|21|26|28|30|24`),
  funnel: t(`Stage|People
Visited|12400
Signed up|4860
Started a trial|2310
Added a card|1240
Subscribed|860`),
  waterfall: t(`Step|Amount
Opening|420
New sales|186
Upgrades|94
Refunds|-48
Cancelled|-112
Fees|-37
Closing|`),
  sankey: t(`From|To|Amount
Salary|Income|4200
Freelance|Income|1100
Income|Housing|1650
Income|Food|780
Income|Transport|390
Income|Savings|1300
Income|Leisure|620
Income|Taxes|560
Housing|Rent|1350
Housing|Energy|300`),
};

export const sampleFor = (id: ChartId): Table => SAMPLES[id];

/** Whether a table is still a sample exactly as it came, so replacing it loses nothing. */
export function isSample(table: Table): boolean {
  const text = JSON.stringify([table.head, table.rows]);
  return table.rows.length === 0 || (Object.keys(SAMPLES) as ChartId[]).some((id) => JSON.stringify([SAMPLES[id].head, SAMPLES[id].rows]) === text);
}

/** New numbers between `lo` and `hi` in the columns the chart draws. Labels and headings stay. */
export function randomTable(table: Table, id: ChartId, roles: Roles, lo: number, hi: number, seed: number): Table {
  const rand = createRandom(seed);
  const from = Math.min(lo, hi);
  const to = Math.max(lo, hi);
  const whole = Math.round(from) === from && Math.round(to) === to && to - from >= 10;
  const write = (v: number) => String(whole ? Math.round(v) : Number(v.toFixed(to - from < 1 ? 3 : 1)));
  const at = (share: number) => from + (to - from) * share;
  const base = table.rows.length > 0 ? table : sampleFor(id);
  const has = Object.keys(roles).some((k) => roles[k].length > 0);
  const used = base === table && has ? roles : guessRoles(base, typeOf(id).slots);
  const columns = typeOf(id).slots.filter((s) => s.numeric).reduce<number[]>((list, s) => list.concat(used[s.id] || []), []);
  const rows = base.rows.map((r) => r.slice());
  if (id === 'candlestick' && columns.length >= 4) {
    // Each day opens where the last one closed, or the candles would not join up.
    let price = at(0.3 + rand() * 0.4);
    const span = (to - from) * 0.12;
    const hold = (v: number) => Math.min(to, Math.max(from, v));
    for (const r of rows) {
      const close = hold(price + (rand() - 0.48) * span * 2);
      r[columns[0]] = write(price);
      r[columns[1]] = write(hold(Math.max(price, close) + rand() * span * 0.7));
      r[columns[2]] = write(hold(Math.min(price, close) - rand() * span * 0.7));
      r[columns[3]] = write(close);
      price = close;
    }
    return { head: base.head, rows };
  }
  for (const column of columns) {
    // Values for a spread bunch in the middle; a sequence drifts; everything else is even.
    const bunch = id === 'histogram' || id === 'box';
    const drift = typeOf(id).group === 'trend';
    let level = rand();
    const list = rows.map(() => {
      if (bunch) return at((rand() + rand() + rand() + rand()) / 4);
      if (!drift) return at(rand());
      level = Math.min(1, Math.max(0, level + (rand() - 0.45) * 0.4));
      return at(level);
    });
    if (id === 'funnel') list.sort((a, b) => b - a);
    rows.forEach((r, i) => {
      // A waterfall keeps its blank cells: they are the totals.
      if (id === 'waterfall' && parseNumber(r[column] || '') === null) return;
      r[column] = write(list[i]);
    });
  }
  return { head: base.head, rows };
}
