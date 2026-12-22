// tasks.mjs: what a session asks. A hundred data tasks with made-up tables that are different in every session, and the
// follow-up questions of multi-turn sessions. No network, no chain. The idea of a different task for every session, and
// the nineteen tasks in MALTO_TASKS, were contributed by malto (@maltokripto).

import { DATA_QUESTION, FOLLOW_UPS, dataPrompt, seeded } from "./lib.mjs";

const day = (start, i) => new Date(start + i * 864e5).toISOString().slice(0, 10);
const when = (start, i, minutes) => new Date(start + i * minutes * 6e4).toISOString().slice(0, 16).replace("T", " ");
const pick = (list, i) => list[i % list.length];
const any = (r, list) => list[Math.floor(r() * list.length)];
const int = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const num = (r, lo, hi, digits = 2) => (lo + r() * (hi - lo)).toFixed(digits);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * malto's tasks: id, kind of table (KIND_FOLLOW_UPS), question in Turkish and English, CSV header, one made-up row
 * (r: seeded random, i: row number).
 */
const MALTO_TASKS = [
  ["sales", "series",
    "Günlük satış ve talep verilerini analiz et. Tarih sırasına göre haftalık ve tam aylık sipariş toplamlarını, büyüme oranlarını, 7 ve 30 günlük hareketli ortalamaları hesapla. Siparişlerdeki genel trendi ve haftalık mevsimselliği belirle. Veri setindeki son tarihi açıkça belirt ve bu tarihten sonraki 30 takvim günü için günlük sipariş tahmini üret. Gelecek tarihlere ait gerçek gözlem bulunmadığını kabul et; tahminleri mevcut veriden türet, kullandığın yöntemi ve varsayımları açıkla. 30 günlük toplam tahmini ve belirsizlikleri de raporla.",
    "Analyze daily sales and demand. Calculate weekly and complete-calendar-month order totals, growth rates, and 7-day and 30-day moving averages in chronological order. Identify the underlying order trend and weekly seasonality. State the final date in the dataset explicitly and produce daily order forecasts for the next 30 calendar days after that date. Treat the absence of future actual observations as expected; derive forecasts from the available history and explain the method and assumptions. Also report the 30-day total forecast and its uncertainties.",
    "date,orders,revenue_usd,ad_spend_usd,visitors,returns",
    (r, i) => {
      const orders = Math.max(1, Math.round(160 + i * 0.12 + 22 * Math.sin((2 * Math.PI * i) / 7) + 9 * Math.sin((2 * Math.PI * i) / 30) + (r() - 0.5) * 36));
      const ad = 450 + i * 0.25 + r() * 180;
      const revenue = orders * (42 + r() * 10);
      const visitors = Math.max(1, Math.round(1500 + orders * 6.5 + ad * 0.7 + (r() - 0.5) * 250));
      const returns = Math.round(orders * (0.025 + r() * 0.025));
      return `${day(Date.UTC(2024, 0, 1), i)},${orders},${revenue.toFixed(2)},${ad.toFixed(2)},${visitors},${returns}`;
    }],
  ["ab-test", "trial",
    "İki bağımsız deney grubunun sonuçlarını karşılaştır. Her grup için örneklem sayısını, ortalamayı, medyanı, varyansı ve standart sapmayı hesapla. Grupların ortalamalarını Welch bağımsız örneklem t-testi ile karşılaştır; t-istatistiğini, serbestlik derecesini, p-değerini, %95 güven aralığını ve Cohen's d etki büyüklüğünü raporla. Sonucu istatistiksel anlamlılık ve pratik önem açısından yorumla.",
    "Compare the outcomes of two independent experimental groups. For each group, calculate sample size, mean, median, variance and standard deviation. Compare group means using Welch's independent-samples t-test; report the t-statistic, degrees of freedom, p-value, 95% confidence interval and Cohen's d effect size. Interpret both statistical significance and practical importance.",
    "sample_id,group,outcome,age,compliance_pct",
    (r, i) => {
      const group = i % 2 ? "B" : "A";
      return `${i + 1},${group},${((group === "B" ? 56 : 50) + (r() - 0.5) * 20).toFixed(2)},${18 + Math.floor(r() * 45)},${(70 + r() * 30).toFixed(1)}`;
    }],
  ["segments", "items",
    "Müşteri davranışlarını K-means ile segmentlere ayır. customer_id alanını kümeleme değişkeni olarak kullanma. annual_spend, visits_month, avg_basket, months_member ve returns değişkenlerini analiz et. Değişkenlerin farklı ölçeklerde olmasının etkisini açıkla ve sayısal değişkenleri kümeleme öncesinde standardize et. k=2 ile k=6 arasındaki çözümleri karşılaştır; elbow ve silhouette yöntemlerinden yararlanarak uygun küme sayısını gerekçelendir. Her küme için müşteri sayısını, standartlaştırılmamış ölçekte merkez değerlerini ve ayırt edici özelliklerini raporla. Segmentleri iş açısından yorumla; verinin desteklemediği sonuçları uydurma.",
    "Segment customers using K-means. Do not use customer_id as a clustering feature. Analyze annual_spend, visits_month, avg_basket, months_member and returns. Explain the effect of different feature scales and standardize numeric features before clustering. Compare solutions for k=2 through k=6; use the elbow and silhouette methods to justify the appropriate number of clusters. Report each cluster size, centroids in the original unstandardized units, and distinguishing characteristics. Interpret the segments from a business perspective; do not invent conclusions unsupported by the data.",
    "customer_id,annual_spend,visits_month,avg_basket,months_member,returns",
    (r, i) => {
      const p = pick([
        { spend: 950, visits: 8, basket: 38, months: 18, returns: 1 }, { spend: 1800, visits: 3.2, basket: 115, months: 42, returns: 1 },
        { spend: 2600, visits: 9.5, basket: 72, months: 68, returns: 2 }, { spend: 420, visits: 1.8, basket: 48, months: 5, returns: 0 },
      ], i);
      const visits = Math.max(0.5, p.visits - 0.8 + r() * 1.6);
      const months = Math.max(1, Math.round(p.months - 7 + r() * 15));
      const returns = Math.max(0, Math.min(5, Math.round(p.returns - 1 + r() * 3)));
      return `${1000 + i},${(p.spend * (0.9 + r() * 0.2)).toFixed(2)},${visits.toFixed(1)},${(p.basket * (0.9 + r() * 0.2)).toFixed(2)},${months},${returns}`;
    }],
  ["monte-carlo", "items",
    "Proje maliyet ve getiri belirsizliğini Monte Carlo yöntemiyle analiz et. Her satırı bir bütün olarak ortak senaryo gözlemi kabul et; maliyet, risk, gecikme, gelir ve başarı olasılığını birbirinden bağımsız örnekleme. Satırları yerine koyarak örnekle ve her denemede success_probability değerine göre başarı durumunu Bernoulli denemesiyle belirle. Gerçekleşen maliyeti base_cost_usd * (1 + cost_risk_pct / 100) olarak hesapla. Başarılı senaryoda net sonucu revenue_usd - gerçekleşen maliyet, başarısız senaryoda -gerçekleşen maliyet olarak hesapla. Net sonuç ve maliyet için ortalama, medyan, yüzde 5 ve yüzde 95 değerlerini; kâr etme olasılığını, başarısızlık olasılığını ve gecikme dağılımını raporla. Örnekleme yöntemini, varsayımları ve modelin sınırlamalarını açıkla.",
    "Analyze project cost and return uncertainty using Monte Carlo simulation. Treat each row as one joint scenario observation; do not sample cost, risk, delay, revenue and success probability independently. Sample complete rows with replacement, and determine success in each trial using a Bernoulli draw based on success_probability. Calculate realized cost as base_cost_usd * (1 + cost_risk_pct / 100). For a successful scenario, calculate net outcome as revenue_usd minus realized cost; for a failed scenario, as negative realized cost. Report mean, median, 5th and 95th percentiles for net outcome and cost; probability of making a profit; failure probability; and the delay distribution. Explain the sampling method, assumptions and limitations of the model.",
    "scenario_id,base_cost_usd,cost_risk_pct,delay_days,revenue_usd,success_probability",
    (r, i) => {
      const severity = r();
      const base = 50000 + r() * 30000;
      const delay = Math.max(0, Math.round(2 + severity * 34 + (r() - 0.5) * 10));
      const revenue = 110000 + r() * 40000 - severity * 12000;
      const success = Math.max(0.55, Math.min(0.99, 0.96 - severity * 0.38 + (r() - 0.5) * 0.08));
      return `${i + 1},${base.toFixed(2)},${(2 + severity * 33).toFixed(2)},${delay},${revenue.toFixed(2)},${success.toFixed(3)}`;
    }],
  ["algorithms", "items",
    "Üç algoritmanın farklı girdi büyüklüklerindeki çalışma süresi ve bellek kullanımını karşılaştır. Büyüme oranlarını hesapla, karmaşıklıkları çıkar ve ölçeklenebilirlik açısından yorumla.",
    "Compare runtime and memory use of three algorithms at different input sizes. Calculate growth rates, infer complexity and discuss scalability.",
    "run_id,input_n,algo_a_ms,algo_b_ms,algo_c_ms,memory_a_mb,memory_b_mb",
    (r, i) => {
      const n = pick([100, 250, 500, 1000, 2000, 5000, 10000, 20000], i);
      const noise = () => 0.9 + r() * 0.2;
      return `${i + 1},${n},${(n * Math.log2(n) * 0.002 * noise()).toFixed(3)},${(n * n * 0.000004 * noise()).toFixed(3)},${(n * 0.018 * noise()).toFixed(3)},${(n * 0.0008).toFixed(2)},${(n * 0.0015).toFixed(2)}`;
    }],
  ["servers", "events",
    "Dağıtık sunucu kümesinin kapasitesini analiz et. Düğüm başına CPU, bellek, istek yükü ve gecikmeyi kullanarak darboğazları, gerekli kapasiteyi ve yük dağıtımını hesapla.",
    "Analyze a distributed server cluster. Use per-node CPU, memory, request load and latency to calculate bottlenecks, required capacity and load distribution.",
    "sample_id,node_id,cpu_cores,cpu_pct,memory_gb,memory_pct,requests_sec,latency_ms",
    (r, i) => `${i + 1},${(i % 12) + 1},${4 + Math.floor(r() * 29)},${(25 + r() * 72).toFixed(1)},${8 + Math.floor(r() * 121)},${(30 + r() * 65).toFixed(1)},${Math.floor(300 + r() * 3000)},${(8 + r() * 180).toFixed(1)}`],
  ["queries", "events",
    "Veritabanı sorgu performansını incele. Tablo büyüklüğü, indeks türü, taranan satır, sorgu süresi ve eşzamanlılık verilerinden en etkili optimizasyonları belirle.",
    "Examine database query performance. Use table size, index type, rows scanned, query duration and concurrency to identify the most effective optimizations.",
    "query_id,table_rows,index_type,rows_scanned,duration_ms,concurrency",
    (r, i) => `${i + 1},${Math.round(1e4 + r() * 9e6)},${pick(["none", "btree", "hash", "composite"], i)},${Math.round(100 + r() * 1e6)},${(2 + r() * 900).toFixed(2)},${1 + Math.floor(r() * 180)}`],
  ["escrow-audit", "events",
    "Escrow akıllı kontratındaki işlem kayıtlarını ve denetim bulgularını değerlendir. Yetki, durum geçişi, tekrar giriş ve ödeme tutarsızlığı risklerini sınıflandır; önem derecesine göre düzeltme planı oluştur.",
    "Assess escrow smart-contract transaction records and audit findings. Classify authorization, state-transition, reentrancy and payment-consistency risks; create a severity-ranked remediation plan.",
    "finding_id,component,severity,occurrences,affected_value_usd,mitigation_effort",
    (r, i) => `${i + 1},${pick(["deposit", "release", "refund", "admin", "callback"], i)},${pick(["low", "medium", "high", "critical"], Math.floor(r() * 4))},${1 + Math.floor(r() * 40)},${(100 + r() * 90000).toFixed(2)},${1 + Math.floor(r() * 20)}`],
  ["api-latency", "series",
    "REST API performans kayıtlarını analiz et. Gecikme dağılımını, p50, p95 ve p99 değerlerini, hata oranını ve saniye başına istekleri hesapla; kapasite ve güvenilirlik önerileri sun.",
    "Analyze REST API performance logs. Calculate latency distribution, p50, p95 and p99, error rate and requests per second; recommend capacity and reliability improvements.",
    "minute,requests,errors,avg_latency_ms,max_latency_ms,cpu_pct",
    (r, i) => `${i},${500 + Math.floor(r() * 4500)},${Math.floor(r() * 90)},${(20 + r() * 180).toFixed(2)},${(150 + r() * 1200).toFixed(2)},${(20 + r() * 78).toFixed(1)}`],
  ["classifiers", "trial",
    "Üç sınıflandırma modelinin tahminlerini gerçek etiketlerle karşılaştır. Her model için karmaşıklık matrisi, doğruluk, precision, recall ve F1 skorlarını hesapla.",
    "Compare predictions from three classification models with ground-truth labels. Calculate confusion matrices, accuracy, precision, recall and F1 for each model.",
    "sample_id,true_label,model_a,model_b,model_c,confidence_a",
    (r, i) => {
      const y = r() < 0.5 ? 1 : 0;
      const guess = (p) => (r() < p ? y : 1 - y);
      return `${i + 1},${y},${guess(0.78)},${guess(0.84)},${guess(0.73)},${(0.5 + r() * 0.5).toFixed(3)}`;
    }],
  ["neural-network", "items",
    "Bir sinir ağı mimarisinin parametre ve bellek maliyetini hesapla. Katman boyutları, batch büyüklüğü ve veri tipi üzerinden eğitim ve çıkarım gereksinimlerini karşılaştır.",
    "Calculate parameter and memory costs for a neural-network architecture. Compare training and inference requirements using layer sizes, batch size and data type.",
    "layer,input_units,output_units,batch_size,bytes_per_parameter,activation_bytes",
    (r, i) => {
      const sizes = [128, 256, 512, 1024, 2048, 512, 256, 64];
      const out = pick(sizes, i + 1);
      const batch = 8 + Math.floor(r() * 120);
      return `${i + 1},${pick(sizes, i)},${out},${batch},${i % 2 ? 2 : 4},${out * batch * 4}`;
    }],
  ["cpu-gpu", "items",
    "CPU ve GPU benchmark sonuçlarını karşılaştır. Matris boyutu, işlem süresi, bellek kullanımı ve veri aktarım gecikmesini değerlendir; hızlanma oranını ve başabaş noktasını hesapla.",
    "Compare CPU and GPU benchmark results. Evaluate matrix size, runtime, memory use and transfer latency; calculate speedup and the break-even point.",
    "run_id,matrix_n,cpu_ms,gpu_compute_ms,transfer_ms,cpu_memory_mb,gpu_memory_mb",
    (r, i) => {
      const n = pick([128, 256, 512, 1024, 2048, 4096, 8192], i);
      return `${i + 1},${n},${((n ** 3 / 8e5) * (0.9 + r() * 0.2)).toFixed(2)},${((n ** 3 / 1.5e7) * (0.9 + r() * 0.2)).toFixed(2)},${(1 + r() * 20).toFixed(2)},${((n * n * 4) / 1e6).toFixed(2)},${(((n * n * 4) / 1e6) * 1.2).toFixed(2)}`;
    }],
  ["agent-logs", "events",
    "AI ajanının araç kullanım kayıtlarını değerlendir. Görev başarısı, adım sayısı, süre, token maliyeti ve hata türlerini karşılaştır; en verimli karar stratejisini belirle.",
    "Evaluate AI-agent tool-use logs. Compare task success, step count, duration, token cost and error types; identify the most efficient decision strategy.",
    "task_id,strategy,steps,duration_sec,input_tokens,output_tokens,success,error_count",
    (r, i) => `${i + 1},${pick(["react", "plan_execute", "round_robin", "priority"], i)},${1 + Math.floor(r() * 15)},${(2 + r() * 90).toFixed(1)},${500 + Math.floor(r() * 9000)},${100 + Math.floor(r() * 1800)},${r() < 0.82 ? 1 : 0},${Math.floor(r() * 4)}`],
  ["model-errors", "events",
    "Model hata kayıtlarını analiz et. Hata türlerini ve veri gruplarını sınıflandır, hata oranlarını hesapla, performans farklarını belirle ve iyileştirme önceliklerini gerekçelendir.",
    "Analyze model error records. Classify error types and data groups, calculate error rates, identify performance gaps and justify improvement priorities.",
    "case_id,segment,predicted_score,actual_score,error_type,review_minutes",
    (r, i) => {
      const predicted = 20 + r() * 80;
      const actual = Math.max(0, Math.min(100, predicted + (r() - 0.5) * 30));
      const type = Math.abs(actual - predicted) < 3 ? "classification" : actual > predicted ? "underestimate" : "overestimate";
      return `${i + 1},${pick(["A", "B", "C", "D"], i)},${predicted.toFixed(2)},${actual.toFixed(2)},${type},${1 + Math.floor(r() * 30)}`;
    }],
  ["portfolio", "series",
    "Beş varlıktan oluşan portföyün getiri ve riskini değerlendir. Varlık getirileri arasındaki korelasyonları incele; beklenen getiri, volatilite ve çeşitlendirme etkisini hesapla.",
    "Evaluate the return and risk of a five-asset portfolio. Examine correlations among asset returns; calculate expected return, volatility and diversification effects.",
    "date,asset_a_pct,asset_b_pct,asset_c_pct,asset_d_pct,asset_e_pct",
    (r, i) => {
      const market = r() - 0.5; // shared by all five, so their returns correlate
      const ret = (beta, spread, mean) => (mean + market * beta + (r() - 0.5) * spread).toFixed(3);
      return `${day(Date.UTC(2024, 0, 1), i)},${ret(2.4, 2.6, 0.5)},${ret(3.2, 3.4, 0.5)},${ret(1.6, 2, 0.5)},${ret(4, 4.2, 0.5)},${ret(1, 1.6, 0.25)}`;
    }],
  ["supply", "items",
    "Depolar ve dağıtım noktaları arasındaki tedarik planını optimize et. Talep, kapasite ve birim taşıma maliyetlerinden toplam maliyeti minimize eden dağıtım çözümünü bul.",
    "Optimize a supply plan between warehouses and delivery points. Find the distribution solution minimizing total cost from demand, capacity and unit transport costs.",
    "route_id,warehouse,destination,demand_units,capacity_units,cost_per_unit",
    (r, i) => `${i + 1},${pick(["W1", "W2", "W3"], i)},${pick(["D1", "D2", "D3", "D4", "D5"], i)},${50 + Math.floor(r() * 500)},${200 + Math.floor(r() * 1200)},${(1 + r() * 15).toFixed(2)}`],
  ["production", "items",
    "Üretim sisteminde maliyet, kalite ve kapasite hedeflerini birlikte değerlendir. Kısıtları belirle, alternatif çözümleri karşılaştır ve Pareto-optimal seçenekleri açıkla.",
    "Evaluate cost, quality and capacity objectives in a production system. Define constraints, compare alternatives and explain Pareto-optimal options.",
    "line_id,units_per_hour,cost_per_unit,defect_rate_pct,energy_kwh,setup_minutes",
    (r, i) => `${i + 1},${100 + Math.floor(r() * 900)},${(2 + r() * 18).toFixed(2)},${(r() * 8).toFixed(3)},${(20 + r() * 180).toFixed(2)},${5 + Math.floor(r() * 90)}`],
  ["consensus", "items",
    "Blockchain konsensüs performansını karşılaştır. Farklı protokollerin işlem kapasitesi, kesinleşme gecikmesi, hata toleransı ve enerji tüketimini sayısal olarak değerlendir.",
    "Compare blockchain-consensus performance. Quantitatively evaluate transaction throughput, finality latency, fault tolerance and energy consumption across protocols.",
    "test_id,protocol,tps,finality_sec,validator_count,energy_kwh_day,fault_tolerance_pct",
    (r, i) => `${i + 1},${pick(["PoW", "PoS", "PBFT", "Tendermint"], i)},${Math.round(50 + r() * 9000)},${(0.2 + r() * 90).toFixed(2)},${10 + Math.floor(r() * 990)},${(5 + r() * 5000).toFixed(2)},${(20 + r() * 33).toFixed(1)}`],
  ["compute-nodes", "items",
    "Dağıtık AI hesaplama ağındaki düğümleri değerlendir. İşlem gücü, gecikme, güvenilirlik ve maliyete göre görev dağıtımı tasarla; toplam süre ve maliyeti azaltan stratejiyi açıkla.",
    "Evaluate nodes in a distributed AI-compute network. Design task allocation using compute power, latency, reliability and cost; explain a strategy minimizing total time and cost.",
    "node_id,compute_units,latency_ms,uptime_pct,cost_per_hour_usd,queue_tasks",
    (r, i) => `${i + 1},${100 + Math.floor(r() * 9900)},${5 + Math.floor(r() * 250)},${(85 + r() * 14.9).toFixed(2)},${(0.02 + r() * 3).toFixed(3)},${Math.floor(r() * 100)}`],
];

/** Our own eighty tasks: id, kind of table, question in Turkish and English, CSV header, one made-up row (s: kept between rows). */
const OUR_TASKS = [
  // --- shops and online sales ---
  ["store-visits", "series",
    "Bir mağaza zincirinin günlük ziyaretçi ve satış kayıtlarını incele. Mağaza başına ziyaretçiden alıcıya dönüşüm oranını ve alıcı başına ciroyu hesapla, hafta içi ile hafta sonunu karşılaştır. Personel sayısı dönüşümü etkiliyor mu? En çok kazandıracak iki değişikliği öner.",
    "Examine daily visitor and sales records of a chain of shops. For each shop compute the conversion from visitor to buyer and the revenue per buyer, and compare weekdays with weekends. Does the number of staff affect conversion? Recommend the two changes that would earn the most.",
    "date,store,visitors,buyers,revenue_eur,staff",
    (r, i) => {
      const d = Math.floor(i / 5);
      const weekend = d % 7 > 4 ? 1.5 : 1;
      const staff = int(r, 3, 9);
      const visitors = Math.round((220 + (i % 5) * 60) * weekend * (0.8 + r() * 0.4));
      const buyers = Math.round(visitors * (0.14 + staff * 0.012 + r() * 0.05));
      return `${day(Date.UTC(2025, 0, 6), d)},S${(i % 5) + 1},${visitors},${buyers},${(buyers * (24 + r() * 14)).toFixed(2)},${staff}`;
    }],
  ["cart-abandon", "events",
    "Bir e-ticaret sitesinde yarım bırakılan sepetleri analiz et. Müşteriler en çok hangi adımda vazgeçiyor, cihaza ve sepet tutarına göre nasıl değişiyor? Vazgeçme adımlarının kaybettirdiği toplam tutarı hesapla ve en çok parayı geri kazandıracak düzeltmeyi sayıyla gerekçelendir.",
    "Analyse abandoned carts of an online shop. At which step do customers give up most, and how does it change with device and cart value? Compute the total value lost at each step and justify with numbers the fix that would win back the most money.",
    "session_id,device,items,cart_value_eur,step_left,minutes_on_site,returning_customer",
    (r, i) => `${50000 + i},${any(r, ["mobile", "mobile", "desktop", "tablet"])},${int(r, 1, 9)},${num(r, 8, 320)},${any(r, ["cart", "address", "shipping", "payment", "payment", "coupon"])},${num(r, 0.5, 38, 1)},${int(r, 0, 1)}`],
  ["price-tests", "trial",
    "Ürünlerde yapılan fiyat değişikliklerinin satışa etkisini ölç. Her ürün için talep esnekliğini ve kâr değişimini hesapla, fiyat artışına dayanıklı ve duyarlı ürünleri ayır. Hangi ürünlerde fiyat artırılmalı, hangilerinde geri alınmalı?",
    "Measure how price changes affected sales. For each product compute the price elasticity of demand and the change in profit, and separate products that withstand a price increase from sensitive ones. Where should the price go up, and where should the change be undone?",
    "product_id,price_before,price_after,units_before,units_after,unit_cost,weeks",
    (r, i) => {
      const before = 5 + r() * 90;
      const change = (r() - 0.35) * 0.3;
      const units = int(r, 80, 1500);
      return `P${1000 + i},${before.toFixed(2)},${(before * (1 + change)).toFixed(2)},${units},${Math.max(1, Math.round(units * (1 - change * (0.4 + r() * 2.4))))},${(before * (0.45 + r() * 0.25)).toFixed(2)},${int(r, 2, 8)}`;
    }],
  ["stock-levels", "items",
    "Bir deponun stok listesini değerlendir. Her ürün için kaç günlük stok kaldığını ve yeniden sipariş noktasını hesapla, tükenme riski olanlarla gereğinden fazla stoklananları ayır. Fazla stoğa bağlanan parayı ve bugün verilmesi gereken siparişleri listele.",
    "Assess a warehouse's stock list. For each product compute how many days of stock are left and its reorder point, and separate those about to run out from the overstocked ones. List the money tied up in excess stock and the orders that must be placed today.",
    "sku,stock_units,daily_sales,lead_time_days,unit_cost_eur,shelf_life_days",
    (r, i) => `K${2000 + i},${int(r, 0, 2400)},${num(r, 0.5, 60, 1)},${int(r, 2, 45)},${num(r, 0.8, 95)},${any(r, [30, 60, 90, 180, 365, 730])}`],
  ["reviews", "events",
    "Ürün yorumlarının puanlarını incele. Ürün başına ortalama puanı, bir yıldızların payını ve doğrulanmış alıcı yorumlarının farkını hesapla. Satın almadan sonra geçen süre puanı değiştiriyor mu? Güvenilir görünmeyen yorum kümeleri varsa göster.",
    "Examine product review scores. For each product compute the average rating, the share of one-star reviews and how verified buyers differ. Does the time since purchase change the rating? Point out clusters of reviews that do not look trustworthy.",
    "review_id,product,stars,word_count,verified,days_after_purchase,helpful_votes",
    (r, i) => `${i + 1},${any(r, ["kettle", "toaster", "lamp", "fan", "scale", "mixer"])},${any(r, [1, 2, 3, 4, 4, 5, 5, 5])},${int(r, 2, 220)},${r() < 0.78 ? 1 : 0},${int(r, 0, 180)},${int(r, 0, 60)}`],
  ["coupons", "items",
    "Kupon kampanyalarının gerçekten kazandırıp kazandırmadığını hesapla. Kampanya başına kullanım oranını, kupon maliyetini, ek ciroyu ve yeni müşteri başına maliyeti bul. İndirim oranı arttıkça getiri nerede düşmeye başlıyor? Tekrarlanacak ve bırakılacak kampanyaları ayır.",
    "Work out whether coupon campaigns really paid off. For each campaign find the redemption rate, the cost of the coupons, the extra revenue and the cost per new customer. At which discount does the return start to fall? Separate the campaigns to repeat from those to drop.",
    "campaign_id,discount_pct,coupons_sent,coupons_used,revenue_eur,new_customers,campaign_days",
    (r, i) => {
      const pct = any(r, [5, 10, 15, 20, 25, 30, 40]);
      const sent = int(r, 500, 20000);
      const used = Math.round(sent * (0.01 + pct * 0.0028 + r() * 0.03));
      return `C${100 + i},${pct},${sent},${used},${(used * (55 - pct * 0.5 + r() * 25)).toFixed(2)},${Math.round(used * (0.1 + r() * 0.35))},${int(r, 3, 30)}`;
    }],
  ["product-returns", "events",
    "İade kayıtlarını nedenlerine göre analiz et. Kategori başına en sık iade nedenini, iade başına toplam maliyeti ve iadeye kadar geçen süreyi hesapla. İadelerin ne kadarı beden, açıklama ya da paketleme düzeltilerek önlenebilirdi? Yıllık tasarrufu tahmin et.",
    "Analyse return records by reason. For each category find the most frequent reason, the total cost per return and the time until the return. How many of the returns could have been prevented by fixing sizes, descriptions or packaging? Estimate the yearly saving.",
    "return_id,category,reason,days_kept,refund_eur,shipping_eur,resellable",
    (r, i) => `R${7000 + i},${any(r, ["shoes", "dresses", "phones", "toys", "books"])},${any(r, ["wrong size", "not as described", "damaged", "changed mind", "late delivery"])},${int(r, 1, 30)},${num(r, 9, 260)},${num(r, 2.5, 14)},${r() < 0.7 ? 1 : 0}`],
  ["suppliers", "items",
    "Tedarikçileri fiyat, kalite ve teslimat açısından karşılaştır. Kusur oranını ve geç teslimatı da maliyete ekleyerek her tedarikçinin gerçek birim maliyetini hesapla. Tek tedarikçiye bağımlılık riski nerede? Sipariş payını kimler arasında, nasıl böleceğini öner.",
    "Compare suppliers on price, quality and delivery. Compute each supplier's true unit cost by adding defects and late deliveries to the price. Where is the risk of depending on a single supplier? Propose how to split the orders and among whom.",
    "supplier_id,part,unit_price_eur,defect_pct,late_deliveries_pct,lead_time_days,share_of_orders_pct",
    (r, i) => `T${300 + i},${any(r, ["valve", "gear", "cable", "sensor", "frame", "pump"])},${num(r, 1.2, 48)},${num(r, 0, 6)},${num(r, 0, 35, 1)},${int(r, 3, 60)},${num(r, 0.1, 22, 1)}`],

  // --- markets, chains and money ---
  ["ohlcv", "series",
    "Bir kripto çiftinin saatlik mum verisini analiz et. Trendi, ortalama gerçek aralığı (ATR), en büyük geri çekilmeyi ve hacmin fiyat hareketiyle ilişkisini hesapla. Destek ve direnç gibi davranan seviyeleri sayılarla göster; geçmiş verinin geleceği garanti etmediğini de belirt.",
    "Analyse hourly candles of a crypto pair. Compute the trend, the average true range (ATR), the largest drawdown and how volume relates to price moves. Show with numbers the levels that behave like support and resistance, and state that past data does not guarantee the future.",
    "time,open,high,low,close,volume",
    (r, i, s) => {
      const open = s.close ?? 2400 + r() * 900;
      const close = open * (1 + (r() - 0.497) * 0.018);
      s.close = close;
      return `${when(Date.UTC(2026, 2, 1), i, 60)},${open.toFixed(2)},${(Math.max(open, close) * (1 + r() * 0.005)).toFixed(2)},${(Math.min(open, close) * (1 - r() * 0.005)).toFixed(2)},${close.toFixed(2)},${num(r, 80, 2600, 1)}`;
    }],
  ["trade-journal", "events",
    "Bir yatırımcının işlem günlüğünü değerlendir. Kazanma oranını, ortalama kazanç ve kaybı, işlem başına beklenen değeri ve ücretlerin payını hesapla. Hangi parite, yön ve pozisyon süresi zarar ettiriyor? Alışkanlıklardan gelen hataları verilerle göster.",
    "Review a trader's journal. Compute the win rate, the average win and loss, the expected value per trade and the share taken by fees. Which pair, direction and holding time loses money? Show the mistakes that come from habits with the data.",
    "trade_id,pair,side,entry,exit,size_usd,fee_usd,hours_held",
    (r, i) => {
      const [pair, about] = any(r, [["BTC", 62000], ["ETH", 3100], ["SOL", 145], ["XRP", 0.62], ["AVAX", 28]]);
      const entry = about * (0.9 + r() * 0.2);
      return `${i + 1},${pair},${any(r, ["long", "long", "short"])},${entry.toPrecision(6)},${(entry * (0.95 + r() * 0.105)).toPrecision(6)},${int(r, 50, 5000)},${num(r, 0.05, 6)},${num(r, 0.2, 96, 1)}`;
    }],
  ["funding-rates", "series",
    "Vadeli işlemlerde fonlama oranı, açık pozisyon ve fiyatın birlikte nasıl hareket ettiğini incele. Fonlamanın aşırı yükseldiği dönemlerden sonra fiyat ne yapmış? Tasfiyelerin yoğunlaştığı anları bul ve kaldıraç birikimini gösteren bir uyarı ölçütü öner.",
    "Examine how the funding rate, open interest and price move together in futures. What did the price do after periods of extreme funding? Find the moments when liquidations pile up and propose a warning measure that shows leverage building.",
    "time,price,funding_rate_pct,open_interest_musd,liquidations_musd,long_short_ratio",
    (r, i, s) => {
      s.p = (s.p ?? 61000 + r() * 4000) * (1 + (r() - 0.5) * 0.02);
      s.oi = clamp((s.oi ?? 900) * (1 + (r() - 0.49) * 0.05), 300, 2600);
      return `${when(Date.UTC(2026, 0, 1), i, 480)},${s.p.toFixed(1)},${((r() - 0.42) * 0.08).toFixed(4)},${s.oi.toFixed(1)},${(r() ** 4 * 220).toFixed(2)},${num(r, 0.6, 2.4)}`;
    }],
  ["liquidity-pools", "items",
    "Merkeziyetsiz borsadaki likidite havuzlarını karşılaştır. Hacim/TVL oranını, ücretten gelen yıllık getiriyi ve geçici kayıp (impermanent loss) düşülünce kalan net getiriyi hesapla. Getirisi yüksek görünüp aslında kaybettiren havuzları bul ve riske göre üç gruba ayır.",
    "Compare liquidity pools on a decentralised exchange. Compute the volume/TVL ratio, the yearly return from fees and the net return after impermanent loss. Find pools whose return looks high but actually loses money, and sort them into three risk groups.",
    "pool_id,fee_tier_pct,tvl_usd,volume_24h_usd,impermanent_loss_30d_pct,providers,age_days",
    (r, i) => {
      const tvl = 20000 * 10 ** (r() * 3);
      return `L${400 + i},${any(r, ["0.01", "0.05", "0.30", "1.00"])},${tvl.toFixed(0)},${(tvl * (0.02 + r() ** 2 * 1.6)).toFixed(0)},${(r() ** 2 * 14).toFixed(2)},${int(r, 3, 2400)},${int(r, 1, 900)}`;
    }],
  ["gas-fees", "series",
    "Bir blokzincirin blok doluluğu ve işlem ücretlerini incele. Ücretin en düşük ve en yüksek olduğu saatleri, doluluğun ücreti ne zaman hızla artırdığını ve bekleyen işlemlerin etkisini hesapla. Acil olmayan bir işlem için en ucuz zaman aralığını öner.",
    "Examine block fullness and transaction fees of a blockchain. Find the hours with the lowest and highest fees, the fullness at which fees start to climb quickly and the effect of pending transactions. Recommend the cheapest time window for a transaction that is not urgent.",
    "time,block_fullness_pct,base_fee_gwei,priority_fee_gwei,tx_count,pending_tx",
    (r, i) => {
      const hour = (i / 2) % 24;
      const full = clamp(55 + 28 * Math.sin(((hour - 8) / 24) * 2 * Math.PI) + (r() - 0.5) * 30, 8, 100);
      return `${when(Date.UTC(2026, 3, 6), i, 30)},${full.toFixed(1)},${(6 + (full / 22) ** 3 * (0.7 + r() * 0.6)).toFixed(2)},${num(r, 0.1, 4.5)},${Math.round(full * 2.4 + r() * 40)},${Math.round(full * full * (2 + r() * 9))}`;
    }],
  ["validators", "items",
    "Bir PoS (hisse ispatı) ağındaki validator'ları değerlendir. Komisyon ve kaçırılan blokları hesaba katarak delege edenin gerçek yıllık getirisini hesapla. Payın kaç validator'da toplandığını ölç ve merkezileşmeyi artırmadan iyi getiri sağlayan bir dağılım öner.",
    "Evaluate the validators of a proof-of-stake network. Compute a delegator's true yearly return after commission and missed blocks. Measure how many validators hold most of the stake and propose a split that earns well without adding to centralisation.",
    "validator_id,stake_tokens,commission_pct,uptime_pct,missed_blocks_30d,slashes,delegators",
    (r, i) => {
      const up = 100 - r() ** 3 * 9;
      return `V${i + 1},${Math.round(20000 * 10 ** (r() * 2.3))},${any(r, [0, 2, 5, 5, 8, 10, 100])},${up.toFixed(2)},${Math.round((100 - up) * (60 + r() * 60))},${r() < 0.04 ? 1 : 0},${int(r, 1, 5200)}`;
    }],
  ["wallet-activity", "items",
    "Bir zincirdeki cüzdanların kullanım alışkanlıklarını incele. Cüzdanları işlem sıklığı, hacim ve kullandıkları uygulama sayısına göre gruplara ayır, her grubun ağa katkısını hesapla. Yeni kullanıcıların ne kadarı üçüncü aydan sonra da aktif kalmış?",
    "Examine how wallets on a chain are used. Group the wallets by transaction frequency, volume and number of apps, and compute what each group contributes to the network. What share of new users is still active after the third month?",
    "wallet_id,age_days,tx_count,active_days,volume_usd,apps_used,last_active_days_ago",
    (r, i) => {
      const age = int(r, 5, 900);
      const active = Math.max(1, Math.round(age * r() ** 2));
      return `W${10000 + i},${age},${Math.round(active * (1 + r() * 7))},${active},${(10 ** (1 + r() * 4)).toFixed(2)},${int(r, 1, 24)},${int(r, 0, Math.min(age, 300))}`;
    }],
  ["token-unlocks", "series",
    "Bir token'ın kilit açılış takvimini analiz et. Dolaşımdaki arzın zaman içindeki büyümesini, her dönemde gelen satış baskısını ve ekip ile yatırımcı payının ağırlığını hesapla. Arzın en hızlı arttığı dönemleri bul ve günlük hacimle karşılaştır.",
    "Analyse a token's unlock schedule. Compute how the circulating supply grows, the selling pressure arriving in each period and the weight of the team's and investors' shares. Find the periods with the fastest supply growth and compare them with daily volume.",
    "date,team_unlock,investor_unlock,community_unlock,circulating_supply,daily_volume",
    (r, i, s) => {
      const cliff = i % 30 === 0 ? 14 : 1;
      const team = i > 180 ? Math.round(9000 * cliff * (0.8 + r() * 0.4)) : 0;
      const investors = i > 90 ? Math.round(12000 * cliff * (0.8 + r() * 0.4)) : 0;
      const community = Math.round(21000 * (0.7 + r() * 0.6));
      s.supply = (s.supply ?? 120e6) + team + investors + community;
      return `${day(Date.UTC(2024, 5, 1), i)},${team},${investors},${community},${s.supply},${Math.round(s.supply * (0.004 + r() * 0.03))}`;
    }],
  ["bridge-transfers", "events",
    "Zincirler arası köprü transferlerini incele. Rota başına medyan süreyi, ücret oranını ve başarısızlık oranını hesapla. Takılan transferlerin ortak yanı ne? Küçük ve büyük tutarlar için en uygun rotayı ayrı ayrı öner.",
    "Examine transfers over cross-chain bridges. For each route compute the median time, the fee as a share of the amount and the failure rate. What do the stuck transfers have in common? Recommend the best route separately for small and large amounts.",
    "transfer_id,from_chain,to_chain,amount_usd,fee_usd,minutes,status",
    (r, i) => {
      const amount = 10 ** (1 + r() * 4);
      return `${90000 + i},${any(r, ["ethereum", "base", "solana"])},${any(r, ["arbitrum", "polygon", "bnb"])},${amount.toFixed(2)},${(0.4 + amount * r() * 0.004).toFixed(2)},${(r() ** 3 * 190 + 1).toFixed(1)},${any(r, ["done", "done", "done", "done", "done", "refunded", "stuck"])}`;
    }],
  ["loans", "items",
    "Kredi başvurularının geri ödeme sonuçlarını incele. Gelire göre taksit yükünü hesapla, ödenmeyen kredilerin hangi özelliklerde yoğunlaştığını bul ve basit bir puanlama kuralı kur. Kuralın kaç kötü krediyi yakaladığını, kaç iyi krediyi boşuna reddettiğini göster.",
    "Examine the repayment results of loan applications. Compute the instalment burden relative to income, find where unpaid loans concentrate and build a simple scoring rule. Show how many bad loans the rule catches and how many good ones it rejects for nothing.",
    "loan_id,monthly_income,amount,term_months,rate_pct,late_payments,defaulted",
    (r, i) => {
      const income = int(r, 900, 7800);
      const amount = int(r, 500, 42000);
      const late = Math.floor(r() ** 2 * 7);
      return `${i + 1},${income},${amount},${any(r, [12, 24, 36, 48, 60])},${num(r, 4, 24)},${late},${r() < clamp((amount / income) * 0.012 + late * 0.07, 0.01, 0.8) ? 1 : 0}`;
    }],
  ["invoices", "events",
    "Bir şirketin alacaklarını yaşlandır. 0–30, 31–60, 61–90 ve 90 günden eski alacakları topla, müşteri başına ortalama gecikmeyi hesapla. Nakit akışını en çok hangi müşteriler zorluyor? Tahsilat için öncelik sırası ve beklenen tutarı yaz.",
    "Age a company's receivables. Add up those 0–30, 31–60, 61–90 and over 90 days old and compute the average delay per customer. Which customers strain the cash flow most? Write a priority order for collection with the amount you expect.",
    "invoice_id,customer,amount_eur,issued,terms_days,days_open,paid",
    (r, i) => `F${20000 + i},${any(r, ["Atlas", "Boreal", "Cedar", "Delta", "Ember", "Fjord", "Garnet"])},${num(r, 120, 18500)},${day(Date.UTC(2025, 6, 1), int(r, 0, 170))},${any(r, [15, 30, 30, 45, 60])},${int(r, 1, 150)},${r() < 0.55 ? 1 : 0}`],
  ["budget", "series",
    "Bir ekibin planlanan ve gerçekleşen harcamalarını karşılaştır. Kategori başına sapmayı, en çok aşan kalemleri ve aşımın sürekli mi tek seferlik mi olduğunu hesapla. Kalan dönem için gerçekçi bir bütçe önerisi yaz.",
    "Compare a team's planned and actual spending. For each category compute the deviation, the items that overshoot most and whether the overshoot is steady or a one-off. Write a realistic budget for the rest of the period.",
    "date,category,planned_eur,actual_eur,approved_by,recurring",
    (r, i) => {
      const planned = 40 + r() * 900;
      return `${day(Date.UTC(2025, 0, 2), Math.floor(i / 3))},${any(r, ["travel", "software", "hardware", "training", "ads", "office"])},${planned.toFixed(2)},${(planned * (0.7 + r() * 0.75)).toFixed(2)},M${int(r, 1, 6)},${int(r, 0, 1)}`;
    }],
  ["fx-imports", "series",
    "Döviz kurunun ithalat maliyetine etkisini hesapla. Kur değişiminin birim maliyete ne kadar yansıdığını, en pahalıya gelen alım günlerini ve erken alım yapılsaydı kalacak tutarı bul. Kur riskini azaltacak iki yöntemi verilerle karşılaştır.",
    "Compute the effect of the exchange rate on import costs. Find how much of a rate change passes into the unit cost, the most expensive days to buy and what earlier purchases would have saved. Compare two ways to reduce the currency risk using the data.",
    "date,usd_rate,units_bought,unit_price_usd,freight_usd,customs_pct",
    (r, i, s) => {
      s.rate = (s.rate ?? 38 + r() * 3) * (1 + (r() - 0.46) * 0.009);
      return `${day(Date.UTC(2024, 2, 4), i)},${s.rate.toFixed(4)},${int(r, 0, 900)},${num(r, 11, 14)},${num(r, 150, 2100)},${any(r, [4, 6.5, 8])}`;
    }],
  ["subscriptions", "items",
    "Abonelik kaybını analiz et. Aylık kayıp oranını, müşteri ömür değerini ve ayrılanları kalanlardan ayıran işaretleri bul. Hangi müşteriler ayrılmak üzere? Onları elde tutmak için en fazla ne harcanabileceğini hesapla.",
    "Analyse subscription churn. Find the monthly churn rate, the customer lifetime value and the signs that separate those who left from those who stayed. Which customers are about to leave? Compute the most that could be spent to keep them.",
    "customer_id,plan,months,logins_30d,support_tickets,price_eur,cancelled",
    (r, i) => {
      const logins = Math.floor(r() ** 1.5 * 40);
      const tickets = Math.floor(r() ** 2 * 8);
      const [plan, price] = any(r, [["basic", 9], ["basic", 9], ["plus", 19], ["pro", 49]]);
      return `${30000 + i},${plan},${int(r, 1, 60)},${logins},${tickets},${price},${r() < clamp(0.42 - logins * 0.012 + tickets * 0.05, 0.02, 0.9) ? 1 : 0}`;
    }],

  // --- energy and environment ---
  ["solar", "series",
    "Bir güneş santralinin günlük üretimini değerlendir. Güneşlenme saatine göre beklenen üretimi hesapla, beklenenden düşük kalan günleri bul ve nedenini (sıcaklık, tozlanma, arıza) ayır. Panel temizliğinin kaç kilovatsaat ve kaç para kazandırdığını tahmin et.",
    "Evaluate the daily output of a solar plant. Compute the expected production from the hours of sunshine, find the days that fall short and separate the cause (heat, dust, faults). Estimate how many kilowatt-hours and how much money cleaning the panels brings in.",
    "date,sun_hours,panel_temp_c,dust_index,production_kwh,exported_kwh,cleaned",
    (r, i, s) => {
      const cleaned = r() < 0.05 ? 1 : 0;
      s.dust = cleaned ? 0.2 : Math.min(9.5, (s.dust ?? 1) + r() * 0.35);
      const sun = clamp(8 + 4.5 * Math.sin(((i % 365) / 365) * 2 * Math.PI - 1.3) + (r() - 0.5) * 5, 0.4, 14.5);
      const temp = 18 + sun * 2.3 + (r() - 0.5) * 9;
      const made = sun * 410 * (1 - s.dust * 0.018) * (1 - Math.max(0, temp - 40) * 0.006) * (r() < 0.03 ? 0.4 : 0.95 + r() * 0.08);
      return `${day(Date.UTC(2024, 0, 1), i)},${sun.toFixed(1)},${temp.toFixed(1)},${s.dust.toFixed(1)},${made.toFixed(0)},${(made * (0.55 + r() * 0.35)).toFixed(0)},${cleaned}`;
    }],
  ["power-load", "series",
    "Bir bölgenin saatlik elektrik tüketimini incele. Gün içi yük eğrisini, tepe saatleri ve sıcaklığın tüketime etkisini hesapla. Tepe yükün yüzde beşini başka saatlere kaydırmak santral kapasitesini ne kadar düşürür? Bunun için iki uygulanabilir yol öner.",
    "Examine a region's hourly electricity use. Compute the daily load curve, the peak hours and how temperature affects demand. By how much would moving five per cent of the peak to other hours lower the capacity needed? Propose two practical ways to do it.",
    "time,load_mw,temperature_c,renewables_mw,price_eur_mwh,outage",
    (r, i) => {
      const h = i % 24;
      const temp = 14 + 9 * Math.sin(((h - 9) / 24) * 2 * Math.PI) + 5 * Math.sin(i / 190) + (r() - 0.5) * 3;
      const load = 620 + 170 * Math.sin(((h - 7) / 24) * 2 * Math.PI) + 90 * Math.exp(-((h - 20) ** 2) / 8) + Math.max(0, temp - 22) * 14 + (r() - 0.5) * 50;
      return `${when(Date.UTC(2025, 5, 2), i, 60)},${load.toFixed(1)},${temp.toFixed(1)},${num(r, 40, 330, 1)},${(28 + (load / 620) ** 4 * 32 + r() * 14).toFixed(2)},${r() < 0.004 ? 1 : 0}`;
    }],
  ["wind-turbines", "items",
    "Rüzgâr türbinlerinin performansını karşılaştır. Rüzgâr hızına göre üretmesi gereken gücü hesapla, geride kalan türbinleri ve kayıp enerjiyi bul. Titreşim ve yağ sıcaklığı arıza habercisi olabilir mi? Bakım sırasını gerekçesiyle yaz.",
    "Compare the performance of wind turbines. Compute the power each should produce at its wind speed and find those that lag and the energy lost. Could vibration and oil temperature be early signs of a fault? Write the maintenance order with your reasons.",
    "turbine_id,wind_ms,power_kw,vibration_mms,oil_temp_c,hours_since_service,stops_30d",
    (r, i) => {
      const wind = 3 + r() * 13;
      const wear = r();
      return `T${100 + i},${wind.toFixed(1)},${(clamp(3.1 * wind ** 3, 0, 3300) * (1 - wear * 0.24)).toFixed(0)},${(1.1 + wear * 6 + r()).toFixed(2)},${(46 + wear * 22 + r() * 6).toFixed(1)},${int(r, 10, 6200)},${Math.floor(wear * r() * 9)}`;
    }],
  ["air-quality", "series",
    "Bir kentin hava kalitesi ölçümlerini analiz et. Sınır değerin aşıldığı saatleri say, günün ve haftanın hangi dilimlerinde kirlilik arttığını ve rüzgârın temizleyici etkisini hesapla. Kaynak trafik mi ısınma mı? Verilerle savun.",
    "Analyse air quality readings of a city. Count the hours above the limit, find in which parts of the day and week pollution rises and compute the cleaning effect of wind. Is the source traffic or heating? Argue from the data.",
    "time,pm25,pm10,no2,o3,wind_ms,temperature_c",
    (r, i) => {
      const h = (i * 2) % 24;
      const rush = Math.exp(-((h - 8) ** 2) / 6) + Math.exp(-((h - 19) ** 2) / 8);
      const wind = 0.4 + r() ** 1.6 * 9;
      const pm = (9 + 24 * rush + r() * 14) * (1.35 - Math.min(wind, 8) * 0.11);
      return `${when(Date.UTC(2025, 10, 3), i, 120)},${pm.toFixed(1)},${(pm * (1.4 + r() * 0.6)).toFixed(1)},${(12 + 38 * rush + r() * 12).toFixed(1)},${num(r, 8, 95, 1)},${wind.toFixed(1)},${num(r, -3, 17, 1)}`;
    }],
  ["water-network", "series",
    "Bir şehrin su şebekesinde kaçakları ara. Bölgelere göre verilen ve faturalanan suyun farkını, gece akışını ve basınçla ilişkisini hesapla. Kaçağın en olası olduğu üç bölgeyi ve onarımın yılda kaç metreküp kurtaracağını yaz.",
    "Look for leaks in a city's water network. For each zone compute the gap between supplied and billed water, the night flow and its relation to pressure. Name the three zones where a leak is most likely and how many cubic metres a year a repair would save.",
    "date,zone,supplied_m3,billed_m3,night_flow_m3h,pressure_bar,repairs",
    (r, i) => {
      const zone = i % 8;
      const leak = [0.06, 0.09, 0.31, 0.12, 0.07, 0.24, 0.1, 0.17][zone];
      const supplied = 900 + zone * 170 + r() * 260;
      return `${day(Date.UTC(2025, 1, 1), Math.floor(i / 8))},Z${zone + 1},${supplied.toFixed(0)},${(supplied * (1 - leak - r() * 0.05)).toFixed(0)},${(supplied * leak * 0.05 + r() * 4).toFixed(1)},${num(r, 2.4, 6.1)},${r() < 0.03 ? 1 : 0}`;
    }],
  ["ev-charging", "events",
    "Elektrikli araç şarj istasyonlarının oturumlarını incele. İstasyon başına kullanım oranını, ortalama gücü, bekleme süresini ve kilovatsaat başına geliri hesapla. Şarjı bittiği hâlde yerini boşaltmayan araçların maliyeti ne? Yeni şarj cihazı hangi istasyona kurulmalı?",
    "Examine sessions at electric-vehicle charging stations. For each station compute the utilisation, average power, waiting time and revenue per kilowatt-hour. What do cars that stay plugged in after charging cost? At which station should a new charger go?",
    "session_id,station,energy_kwh,charging_min,idle_min,wait_min,price_eur",
    (r, i) => {
      const energy = 4 + r() * 62;
      return `${i + 1},${any(r, ["north", "mall", "airport", "center", "highway"])},${energy.toFixed(1)},${(energy * (0.7 + r() * 1.6)).toFixed(0)},${Math.floor(r() ** 3 * 160)},${Math.floor(r() ** 2 * 45)},${(energy * (0.29 + r() * 0.2)).toFixed(2)}`;
    }],
  ["building-energy", "items",
    "Binaların enerji tüketimini karşılaştır. Metrekare başına yıllık tüketimi hesapla, yaş ve yalıtımın etkisini ayır, benzer binalara göre fazla harcayanları bul. Yalıtım yatırımının kendini kaç yılda ödediğini hesaplayıp ilk ele alınacak on binayı sırala.",
    "Compare the energy use of buildings. Compute the yearly use per square metre, separate the effects of age and insulation and find those that spend more than similar buildings. Compute how many years an insulation investment takes to pay back and rank the first ten buildings to treat.",
    "building_id,area_m2,built,insulation_class,heating_kwh,electricity_kwh,occupants",
    (r, i) => {
      const area = int(r, 90, 5200);
      const built = int(r, 1955, 2024);
      const grade = int(r, 1, 5);
      return `B${500 + i},${area},${built},${"ABCDE"[grade - 1]},${Math.round(area * (18 + grade * 21 + (2024 - built) * 0.7) * (0.85 + r() * 0.35))},${Math.round(area * (21 + r() * 38))},${Math.max(1, Math.round(area / (22 + r() * 40)))}`;
    }],
  ["earthquakes", "events",
    "Bir deprem kataloğunu incele. Büyüklük–sıklık ilişkisini kurup b değerini hesapla, derinlik dağılımını ve kümelenen artçı dizilerini bul. Kataloğun hangi büyüklüğün altında eksik kaldığını göster. Bu verinin deprem tahmini için neden yetmeyeceğini de açıkla.",
    "Examine an earthquake catalogue. Build the magnitude–frequency relation and compute the b-value, then find the depth distribution and clusters of aftershocks. Show below which magnitude the catalogue is incomplete, and explain why this data is not enough to predict earthquakes.",
    "time,latitude,longitude,depth_km,magnitude,stations",
    (r, i, s) => {
      s.t = (s.t ?? Date.UTC(2025, 0, 1)) + r() ** 2 * 9e6;
      const m = 1.6 - Math.log10(1 - r()) * 0.95;
      return `${new Date(s.t).toISOString().slice(0, 19).replace("T", " ")},${num(r, 36.1, 41.8, 3)},${num(r, 26.2, 43.9, 3)},${num(r, 1.5, 32, 1)},${Math.min(7.2, m).toFixed(1)},${Math.round(5 + m * 9 + r() * 12)}`;
    }],

  // --- farming and food ---
  ["irrigation", "series",
    "Bir tarlanın toprak nemi ve sulama kayıtlarını incele. Nemin günde ne kadar düştüğünü, sıcaklık ve yağışın payını hesapla. Gereğinden erken ya da geç yapılan sulamaları bul ve suyu en az yüzde on azaltan bir sulama kuralı öner.",
    "Examine soil moisture and irrigation records of a field. Compute how much moisture falls per day and the share of temperature and rain in it. Find irrigations done too early or too late and propose a watering rule that saves at least ten per cent of the water.",
    "date,soil_moisture_pct,temperature_c,rain_mm,irrigation_mm,evaporation_mm",
    (r, i, s) => {
      const temp = 17 + 11 * Math.sin((i / 365) * 2 * Math.PI - 1.4) + (r() - 0.5) * 6;
      const rain = r() < 0.2 ? r() * 19 : 0;
      const water = (s.m ?? 30) < 23 && r() < 0.8 ? 8 + r() * 14 : 0;
      const dry = Math.max(0.6, temp * 0.17 + r());
      s.m = clamp((s.m ?? 30) + (rain + water) * 0.55 - dry * 0.75, 9, 46);
      return `${day(Date.UTC(2024, 0, 1), i)},${s.m.toFixed(1)},${temp.toFixed(1)},${rain.toFixed(1)},${water.toFixed(1)},${dry.toFixed(2)}`;
    }],
  ["crop-trial", "trial",
    "Tohum ve gübre denemesinin sonuçlarını değerlendir. Çeşit ve gübre dozlarına göre ortalama verimi, farkların anlamlılığını ve ikisi arasındaki etkileşimi hesapla. Gübre maliyetini düşünce en kârlı seçenek hangisi? Bir sonraki deneme için plan yaz.",
    "Evaluate the results of a seed and fertiliser trial. Compute the average yield by variety and dose, whether the differences are significant and the interaction between the two. Which option earns most after the cost of fertiliser? Write a plan for the next trial.",
    "plot,variety,nitrogen_kg_ha,rain_mm,soil_ph,yield_t_ha,moisture_pct",
    (r, i) => {
      const v = i % 4;
      const dose = [0, 60, 120, 180][Math.floor(i / 4) % 4];
      const made = 3.6 + v * 0.35 + dose * (0.019 - v * 0.0016) - dose * dose * 0.00005 + (r() - 0.5) * 1.1;
      return `${i + 1},V${v + 1},${dose},${int(r, 290, 520)},${num(r, 5.6, 7.7, 1)},${made.toFixed(2)},${num(r, 11, 17, 1)}`;
    }],
  ["greenhouse", "series",
    "Bir seranın iklim kayıtlarını analiz et. Bitkinin rahat ettiği sıcaklık ve nem aralığının dışında geçen süreyi hesapla, CO₂ ve ışığın büyümeyle ilişkisini bul. Isıtma ve havalandırma ayarlarından en çok enerji kaybettirenleri göster ve yeni ayar öner.",
    "Analyse the climate records of a greenhouse. Compute the time spent outside the comfortable range of temperature and humidity, and find how CO₂ and light relate to growth. Show which heating and ventilation settings waste most energy and propose new ones.",
    "time,air_temp_c,humidity_pct,co2_ppm,light_klux,vent_open_pct,growth_mm",
    (r, i) => {
      const h = (i * 3) % 24;
      const light = Math.max(0, 46 * Math.sin(((h - 5) / 15) * Math.PI)) * (0.5 + r() * 0.5);
      const temp = 16 + light * 0.29 + (r() - 0.5) * 4;
      return `${when(Date.UTC(2026, 1, 1), i, 180)},${temp.toFixed(1)},${clamp(94 - temp * 1.1 + (r() - 0.5) * 18, 35, 99).toFixed(0)},${int(r, 380, 1150)},${light.toFixed(1)},${clamp((temp - 21) * 11 + r() * 12, 0, 100).toFixed(0)},${(0.3 + light * 0.045 + r() * 0.4).toFixed(2)}`;
    }],
  ["coffee-shop", "events",
    "Bir kafenin siparişlerini incele. Saatlere göre yoğunluğu, sepet büyüklüğünü ve bekleme süresini hesapla. Hangi ürünler birlikte alınıyor, hangi saatlerde ikinci barista kendini ödüyor? Ortalama sepeti büyütecek iki kampanya öner.",
    "Examine the orders of a coffee shop. Compute how busy each hour is, the basket size and the waiting time. Which items are bought together, and in which hours does a second barista pay off? Propose two offers that would raise the average basket.",
    "order_id,hour,drink,food,total_eur,wait_min,takeaway",
    (r, i) => {
      const hour = any(r, [8, 8, 9, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
      const food = any(r, ["none", "none", "croissant", "cookie", "sandwich"]);
      return `${i + 1},${hour},${any(r, ["espresso", "latte", "latte", "filter", "tea", "mocha"])},${food},${(2.4 + r() * 3 + (food === "none" ? 0 : 2 + r() * 4)).toFixed(2)},${((hour < 10 ? 4 : 1.5) + r() * 5).toFixed(1)},${int(r, 0, 1)}`;
    }],
  ["restaurant-menu", "items",
    "Bir restoranın menüsünü kârlılığa göre düzenle. Yemek başına katkı payını ve popülerliği hesapla, yemekleri dört gruba ayır: çok satıp çok kazandıran, çok satıp az kazandıran, az satıp çok kazandıran ve ikisi de zayıf olan. Fiyatı artırılacak, tarifi ucuzlatılacak ve menüden çıkarılacak yemekleri gerekçesiyle seç.",
    "Arrange a restaurant's menu by profitability. Compute the contribution margin and popularity of each dish and sort them into four groups: popular and profitable, popular but not profitable, profitable but not popular, and neither. Choose with reasons which dishes to price up, make cheaper or take off the menu.",
    "dish_id,course,price_eur,ingredient_cost_eur,sold_30d,prep_min,rating",
    (r, i) => {
      const price = 5 + r() * 27;
      return `Y${1 + i},${any(r, ["starter", "main", "main", "dessert", "side"])},${price.toFixed(2)},${(price * (0.18 + r() * 0.34)).toFixed(2)},${Math.round(8 + r() ** 2 * 620)},${int(r, 3, 38)},${num(r, 3, 5, 1)}`;
    }],
  ["bakery-waste", "series",
    "Bir fırının üretim ve israf kayıtlarını incele. Gün ve ürüne göre satılmadan kalan oranı, kaçırılan satışları ve bunların maliyetini hesapla. Hava ve haftanın günü talebi nasıl değiştiriyor? Yarın için ürün başına üretim adedi öner.",
    "Examine a bakery's production and waste. Compute the unsold share by day and product, the sales missed and what both cost. How do weather and weekday change demand? Recommend how many of each product to bake tomorrow.",
    "date,product,baked,sold,sold_out_hour,temperature_c,rain",
    (r, i, s) => {
      const d = Math.floor(i / 4);
      if (i % 4 === 0) Object.assign(s, { temp: num(r, 3, 31, 1), rain: r() < 0.28 ? 1 : 0 });
      const demand = (1 - s.rain * 0.12) * [180, 120, 90, 60][i % 4] * (d % 7 > 4 ? 1.35 : 1) * (0.75 + r() * 0.5);
      const baked = Math.round([190, 130, 100, 65][i % 4] * (0.9 + r() * 0.2));
      const sold = Math.min(baked, Math.round(demand));
      return `${day(Date.UTC(2025, 8, 1), d)},${["bread", "simit", "bun", "cake"][i % 4]},${baked},${sold},${sold === baked ? int(r, 12, 19) : 21},${s.temp},${s.rain}`;
    }],
  ["cold-chain", "events",
    "Soğuk zincir taşımalarını denetle. Sıcaklık sınırının aşıldığı sevkiyatları, aşım süresini ve bozulmayla ilişkisini hesapla. Sorun araçta mı, rotada mı, mevsimde mi? Bozulma riskini önceden gösteren bir alarm eşiği belirle.",
    "Audit cold-chain shipments. Find the shipments that passed the temperature limit, how long they stayed above it and how that relates to spoilage. Is the problem the vehicle, the route or the season? Set an alarm threshold that shows the risk of spoilage early.",
    "shipment_id,vehicle,route_km,max_temp_c,minutes_above_8c,door_openings,spoiled_pct",
    (r, i) => {
      const above = r() < 0.45 ? 0 : Math.round(r() ** 2 * 260);
      return `${8000 + i},A${int(r, 1, 14)},${int(r, 15, 780)},${(above === 0 ? 4 + r() * 3.9 : 8.1 + above * 0.028 + r() * 2).toFixed(1)},${above},${int(r, 1, 17)},${(above * 0.05 * r()).toFixed(1)}`;
    }],
  ["dairy-herd", "items",
    "Bir süt çiftliğinin sürü kayıtlarını incele. İnek başına süt verimini yaş, yem ve laktasyon gününe göre karşılaştır, yem maliyetine göre kâr etmeyenleri bul. Süt kalitesindeki uyarı işaretleri kimlerde? Yem planı için üç gruplu bir öneri yaz.",
    "Examine the herd records of a dairy farm. Compare milk yield per cow by age, feed and day of lactation and find the cows that do not cover their feed. Which ones show warning signs in milk quality? Write a feeding plan with three groups.",
    "cow_id,age_years,lactation_day,feed_kg,milk_l,fat_pct,somatic_cells_k",
    (r, i) => {
      const dim = int(r, 5, 320);
      const feed = 13 + r() * 12;
      return `I${600 + i},${int(r, 2, 11)},${dim},${feed.toFixed(1)},${(feed * 1.25 * Math.exp(-((dim - 60) ** 2) / 90000) + r() * 6).toFixed(1)},${num(r, 3.1, 4.9)},${Math.round(60 + r() ** 3 * 900)}`;
    }],

  // --- transport and logistics ---
  ["deliveries", "events",
    "Bir kurye ekibinin teslimatlarını değerlendir. Zamanında teslim oranını, kilometre başına süreyi ve gecikmenin nedenlerini (yağmur, mesafe, araç, saat) hesapla. Söz verilen süre kaç dakika olmalı ki siparişlerin yüzde doksanı zamanında gitsin?",
    "Evaluate a courier team's deliveries. Compute the on-time rate, the minutes per kilometre and the causes of delay (rain, distance, vehicle, hour). What promised time would let ninety per cent of the orders arrive on time?",
    "order_id,hour,distance_km,vehicle,rain,prepared_min,delivery_min,late",
    (r, i) => {
      const km = 0.4 + r() * 9;
      const rain = r() < 0.22 ? 1 : 0;
      const car = any(r, ["bike", "scooter", "scooter", "car"]);
      const min = km * { bike: 4.4, scooter: 2.7, car: 3.4 }[car] * (1 + rain * 0.35) + 3 + r() * 11;
      return `${i + 1},${int(r, 10, 22)},${km.toFixed(1)},${car},${rain},${int(r, 4, 27)},${min.toFixed(0)},${min > 28 ? 1 : 0}`;
    }],
  ["bus-line", "series",
    "Bir otobüs hattının sefer kayıtlarını analiz et. Doluluğun ve gecikmenin gün içinde nasıl değiştiğini, peş peşe gelen otobüsleri ve boş giden seferleri bul. Aynı sayıda otobüsle bekleme süresini kısaltan yeni bir sefer aralığı planı yaz.",
    "Analyse the trips of a bus line. Find how occupancy and delay change over the day, the buses that arrive bunched together and the trips that run empty. Write a new headway plan that shortens the waiting time with the same number of buses.",
    "trip_time,passengers,capacity,delay_min,stops_skipped,travel_min",
    (r, i) => {
      const h = 6 + ((i * 0.25) % 17);
      const peak = Math.exp(-((h - 8) ** 2) / 3) + Math.exp(-((h - 18) ** 2) / 4);
      return `${when(Date.UTC(2025, 9, 6, 6), Math.floor(i / 68) * 96 + (i % 68), 15)},${Math.round(8 + 78 * peak + r() * 22)},${any(r, [70, 70, 100])},${(peak * 7 + (r() - 0.3) * 6).toFixed(1)},${r() < 0.06 ? int(r, 1, 3) : 0},${(38 + peak * 17 + r() * 6).toFixed(0)}`;
    }],
  ["flight-delays", "events",
    "Uçuş gecikmelerini nedenlerine göre incele. Havalimanı, saat ve nedene göre ortalama gecikmeyi, zincirleme gecikmeleri ve iptal oranını hesapla. Kalkıştaki gecikmenin ne kadarı havada kapatılıyor? En çok yolcuyu etkileyen nedeni ve çözümünü yaz.",
    "Examine flight delays by cause. Compute the average delay by airport, hour and reason, the knock-on delays and the cancellation rate. How much of a late departure is made up in the air? Name the cause that affects most passengers and how to fix it.",
    "flight_id,airport,hour,departure_delay_min,arrival_delay_min,reason,passengers",
    (r, i) => {
      const late = Math.round(r() ** 3 * 170 - 6);
      return `TK${1000 + i},${any(r, ["IST", "ESB", "ADB", "AYT", "FRA", "AMS"])},${int(r, 5, 23)},${late},${Math.round(late - 9 + r() * 14)},${late < 10 ? "none" : any(r, ["weather", "previous flight", "crew", "traffic", "technical"])},${int(r, 62, 330)}`;
    }],
  ["fleet", "items",
    "Bir araç filosunun yakıt ve bakım giderlerini incele. Kilometre başına toplam maliyeti hesapla, yaş ve yükün tüketime etkisini ayır. Hangi araçlar satılmalı, hangileri bakıma alınmalı? Değişimin kendini kaç ayda ödeyeceğini göster.",
    "Examine the fuel and maintenance costs of a vehicle fleet. Compute the total cost per kilometre and separate the effects of age and load on consumption. Which vehicles should be sold and which serviced? Show in how many months a replacement pays for itself.",
    "vehicle_id,age_years,km_month,fuel_l,avg_load_kg,repair_eur_year,idle_hours_month",
    (r, i) => {
      const age = int(r, 0, 14);
      const km = int(r, 400, 11500);
      const load = int(r, 80, 7800);
      return `N${700 + i},${age},${km},${((km * (9 + load * 0.0016 + age * 0.35 + r() * 2.5)) / 100).toFixed(0)},${load},${Math.round(200 + age * 230 * (0.5 + r()))},${num(r, 1, 58, 1)}`;
    }],
  ["parking", "series",
    "Bir otoparkın doluluk kayıtlarını incele. Saat ve güne göre doluluğu, geri çevrilen araçları ve ortalama kalış süresini hesapla. Saatlik fiyatı değiştirerek geliri artıran ve kuyruğu azaltan bir tarife öner; beklenen etkisini yaz.",
    "Examine the occupancy of a car park. Compute the occupancy by hour and day, the cars turned away and the average stay. Propose a tariff that raises revenue and shortens the queue by changing the hourly price, and give its expected effect.",
    "time,occupied,capacity,entries,exits,turned_away,hourly_price_eur",
    (r, i) => {
      const h = i % 24;
      const share = clamp(0.18 + 0.8 * Math.exp(-((h - 13) ** 2) / 22) + (r() - 0.5) * 0.2, 0.02, 1);
      const full = share >= 0.97;
      return `${when(Date.UTC(2025, 3, 7), i, 60)},${Math.round(share * 420)},420,${Math.round(share * 95 * (0.6 + r()))},${Math.round(share * 90 * (0.6 + r()))},${full ? int(r, 1, 38) : 0},${any(r, [1.5, 2, 2, 2.5, 3])}`;
    }],
  ["taxi-trips", "events",
    "Taksi yolculuklarını analiz et. Saat ve bölgeye göre kazancı, boş geçen süreyi ve kilometre başına geliri hesapla. Bir sürücü sekiz saatlik vardiyayı hangi saatlerde ve bölgelerde geçirmeli? Kazancı ne kadar artırırdı?",
    "Analyse taxi trips. Compute earnings by hour and district, the empty time between rides and the income per kilometre. In which hours and districts should a driver spend an eight-hour shift, and how much more would that earn?",
    "trip_id,hour,pickup_zone,distance_km,duration_min,fare_eur,empty_min_before",
    (r, i) => {
      const km = 0.8 + r() ** 2 * 28;
      return `${i + 1},${int(r, 0, 23)},${any(r, ["center", "airport", "station", "suburb", "campus"])},${km.toFixed(1)},${(km * (1.7 + r() * 2.2) + 2).toFixed(0)},${(1.9 + km * (1.05 + r() * 0.35)).toFixed(2)},${Math.floor(r() ** 2 * 48)}`;
    }],
  ["container-port", "events",
    "Bir konteyner limanının gemi kayıtlarını incele. Bekleme ve elleçleme sürelerini, vinç başına saatteki hareketi ve rıhtım doluluğunu hesapla. Gecikmenin nedeni vinç mi, rıhtım mı, gemilerin peş peşe gelmesi mi? Kapasiteyi artıran en ucuz adımı seç.",
    "Examine the ship calls of a container port. Compute waiting and handling times, moves per crane per hour and berth occupancy. Are the delays caused by cranes, berths or ships arriving together? Choose the cheapest step that adds capacity.",
    "call_id,berth,containers,cranes,wait_h,handling_h,yard_full_pct",
    (r, i) => {
      const boxes = int(r, 120, 4800);
      const cranes = int(r, 1, 5);
      const yard = 40 + r() * 58;
      return `G${i + 1},R${int(r, 1, 6)},${boxes},${cranes},${(r() ** 2 * 40 + Math.max(0, yard - 80) * 0.6).toFixed(1)},${(boxes / (cranes * (17 + r() * 14))).toFixed(1)},${yard.toFixed(0)}`;
    }],
  ["traffic-counts", "series",
    "Bir kavşağın trafik sayımlarını değerlendir. Yönlere göre yoğun saatleri, ortalama hızı ve kuyruk uzunluğunu hesapla. Yeşil ışık süreleri yöndeki araç sayısıyla orantılı mı? Toplam beklemeyi azaltan yeni bir ışık planı çıkar.",
    "Evaluate the traffic counts of a junction. Compute the busy hours, average speed and queue length for each direction. Are the green-light times in proportion to the cars in each direction? Work out a new signal plan that lowers the total waiting time.",
    "time,direction,cars,trucks,avg_speed_kmh,queue_m,green_sec",
    (r, i) => {
      const h = (Math.floor(i / 4) * 0.5) % 24;
      const rush = Math.exp(-((h - 8.5) ** 2) / 4) + Math.exp(-((h - 18) ** 2) / 5);
      const cars = Math.round([260, 240, 130, 110][i % 4] * (0.2 + rush) * (0.7 + r() * 0.6));
      return `${when(Date.UTC(2025, 9, 13), Math.floor(i / 4), 30)},${"NSEW"[i % 4]},${cars},${Math.round(cars * r() * 0.12)},${clamp(52 - cars * 0.11 + (r() - 0.5) * 8, 6, 60).toFixed(0)},${Math.round(cars * r() * 0.6)},${any(r, [20, 25, 30, 35])}`;
    }],
  ["bike-share", "series",
    "Bir bisiklet paylaşım sisteminin istasyon kayıtlarını incele. Hava ve saate göre kiralamaları, boş kalan ve taşan istasyonları hesapla. Gece yapılacak taşıma için kaç bisikletin hangi istasyondan hangisine gideceğini planla.",
    "Examine the station records of a bike-sharing system. Compute rentals by weather and hour, and the stations that run empty or overflow. Plan how many bikes a night van should move from which station to which.",
    "time,station,rentals,returns,bikes_left,docks,temperature_c,rain",
    (r, i, s) => {
      const k = i % 6;
      s.left ??= [12, 9, 14, 6, 10, 17];
      if (k === 0) Object.assign(s, { temp: num(r, 6, 31, 1), rain: r() < 0.2 ? 1 : 0 });
      const { rain } = s;
      const out = Math.round(r() * 11 * (rain ? 0.35 : 1) + (k < 3 ? 1 : 0));
      const back = Math.round(r() * 11 * (rain ? 0.35 : 1) + (k < 3 ? 0 : 1));
      s.left[k] = clamp(s.left[k] - out + back, 0, 24);
      return `${when(Date.UTC(2025, 4, 5, 6), Math.floor(i / 6), 60)},D${k + 1},${out},${back},${s.left[k]},24,${s.temp},${rain}`;
    }],

  // --- software and operations ---
  ["ci-builds", "events",
    "Bir yazılım ekibinin derleme kayıtlarını analiz et. Başarısızlık oranını, medyan süreyi, önbelleğin kazandırdığı zamanı ve kararsız testleri bul. Bekleme yüzünden kaybedilen geliştirici saatini hesapla ve en çok zaman kazandıracak üç düzeltmeyi sırala.",
    "Analyse a software team's build records. Find the failure rate, the median duration, the time saved by the cache and the flaky tests. Compute the developer hours lost to waiting and rank the three fixes that would save the most time.",
    "build_id,branch,duration_sec,tests,failed_tests,cache_hit,retried,queue_sec",
    (r, i) => {
      const hit = r() < 0.62 ? 1 : 0;
      const failed = r() < 0.2 ? int(r, 1, 14) : 0;
      return `${4000 + i},${any(r, ["main", "feature", "feature", "fix", "release"])},${Math.round((hit ? 240 : 690) * (0.7 + r() * 0.7))},${int(r, 850, 1400)},${failed},${hit},${failed > 0 && r() < 0.5 ? 1 : 0},${Math.round(r() ** 2 * 600)}`;
    }],
  ["bug-tracker", "items",
    "Hata kayıtlarını incele. Modül ve önem derecesine göre çözüm süresini, yeniden açılma oranını ve birikmiş işi hesapla. Hataların yüzde sekseni kodun hangi bölümünden geliyor? Önümüzdeki iki hafta için düzeltme sırası yaz.",
    "Examine bug reports. Compute the time to fix by module and severity, the reopening rate and the backlog. Which part of the code produces eighty per cent of the bugs? Write the order of fixes for the next two weeks.",
    "bug_id,module,severity,days_open,reopened,comments,users_affected",
    (r, i) => {
      const s = int(r, 1, 4);
      return `H${900 + i},${any(r, ["checkout", "checkout", "search", "login", "reports", "sync"])},${s},${Math.round((5 - s) * 0.8 + r() ** 2 * s * 26)},${r() < 0.13 ? int(r, 1, 3) : 0},${int(r, 0, 31)},${Math.round(10 ** (r() * (5 - s)))}`;
    }],
  ["login-logs", "events",
    "Oturum açma kayıtlarında olağan dışı davranış ara. Başarısız denemelerin ülke, saat ve cihaza göre dağılımını hesapla, parola denemesine benzeyen kayıtları normal kullanıcı hatalarından ayır. Gerçek kullanıcıyı rahatsız etmeyecek bir koruma eşiği öner.",
    "Look for unusual behaviour in sign-in records. Compute how failed attempts are spread over country, hour and device, and separate what looks like password guessing from ordinary user mistakes. Propose a protection threshold that does not bother real users.",
    "event_id,hour,country,attempts,success,new_device,seconds_between_tries",
    (r, i) => {
      const guess = r() < 0.08;
      return `${i + 1},${guess ? int(r, 0, 6) : int(r, 7, 23)},${any(r, ["TR", "TR", "DE", "NL", "US", "BR", "VN"])},${guess ? int(r, 9, 140) : int(r, 1, 4)},${guess ? (r() < 0.05 ? 1 : 0) : r() < 0.9 ? 1 : 0},${guess || r() < 0.12 ? 1 : 0},${guess ? num(r, 0.2, 2.5) : num(r, 4, 70)}`;
    }],
  ["cloud-cost", "items",
    "Bir şirketin bulut faturasını incele. Hizmet başına saatlik maliyeti ve boşa duran kapasiteyi hesapla, kapatılabilecek ya da küçültülebilecek kaynakları bul. Rezervasyonla alınınca ucuzlayacak olanları ayır ve aylık tasarrufu adım adım yaz.",
    "Examine a company's cloud bill. Compute the hourly cost and the idle capacity per service and find the resources that could be shut down or made smaller. Separate those that would be cheaper when reserved and write out the monthly saving step by step.",
    "resource_id,service,hours_month,cpu_pct,memory_pct,cost_usd,environment",
    (r, i) => {
      const hours = any(r, [730, 730, 730, 500, 220, 90]);
      return `R${i + 1},${any(r, ["vm", "vm", "database", "storage", "gpu", "cache"])},${hours},${num(r, 0.5, 92, 1)},${num(r, 4, 95, 1)},${(hours * (0.02 + r() ** 3 * 3.4)).toFixed(2)},${any(r, ["production", "staging", "test"])}`;
    }],
  ["app-crashes", "events",
    "Bir mobil uygulamanın çökme kayıtlarını analiz et. Sürüm, cihaz ve ekrana göre çökme oranını ve etkilenen kullanıcı sayısını hesapla. Hangi sürümle başlayan sorun en çok kullanıcıyı etkiliyor? Yayını durdurmayı gerektirecek eşiği belirle.",
    "Analyse the crash records of a mobile app. Compute the crash rate and the number of users affected by version, device and screen. Which problem, starting with which version, hits most users? Set the threshold at which a release should be stopped.",
    "crash_id,app_version,os,memory_free_mb,screen,session_min,users_affected",
    (r, i) => `${i + 1},${any(r, ["5.1.0", "5.2.0", "5.2.1", "5.3.0", "5.3.0"])},${any(r, ["android 13", "android 14", "android 15", "ios 18", "ios 19"])},${int(r, 25, 1900)},${any(r, ["feed", "camera", "camera", "chat", "settings"])},${num(r, 0.1, 48, 1)},${Math.round(1 + r() ** 4 * 900)}`],
  ["page-speed", "items",
    "Bir sitenin sayfalarını hız ve dönüşüm açısından incele. Yükleme süresindeki her ek saniyenin dönüşümü ne kadar düşürdüğünü hesapla, yavaşlığın kaynağını (görsel, betik, sunucu) ayır. Önce hızlandırılacak on sayfayı beklenen gelirle sırala.",
    "Examine the pages of a site for speed and conversion. Compute how much each extra second of loading lowers conversion and separate the source of the slowness (images, scripts, server). Rank the first ten pages to speed up by the revenue expected.",
    "page_id,load_sec,image_kb,script_kb,server_ms,visits,conversion_pct",
    (r, i) => {
      const img = int(r, 40, 5200);
      const js = int(r, 60, 2100);
      const ttfb = int(r, 45, 1300);
      const load = 0.5 + img / 1900 + js / 900 + ttfb / 800 + r() * 0.6;
      return `S${i + 1},${load.toFixed(2)},${img},${js},${ttfb},${Math.round(10 ** (1.5 + r() * 3.2))},${Math.max(0.05, 5.4 - load * 0.55 + (r() - 0.5) * 1.6).toFixed(2)}`;
    }],
  ["support-tickets", "events",
    "Bir destek ekibinin taleplerini incele. İlk yanıt ve çözüm sürelerini kanala ve konuya göre hesapla, memnuniyetin hangi süreden sonra düştüğünü bul. Hazır yanıtla çözülebilecek konuları ve kazandıracağı saati yaz.",
    "Examine a support team's tickets. Compute first-response and resolution times by channel and topic and find after how long satisfaction falls. Name the topics that a ready answer could solve and the hours it would save.",
    "ticket_id,channel,topic,first_reply_min,resolve_hours,messages,satisfaction",
    (r, i) => {
      const reply = Math.round(2 + r() ** 2 * 420);
      const hours = 0.2 + r() ** 2 * 70;
      return `${60000 + i},${any(r, ["chat", "email", "email", "phone"])},${any(r, ["billing", "login", "refund", "bug", "how-to"])},${reply},${hours.toFixed(1)},${int(r, 1, 19)},${clamp(Math.round(5.4 - reply / 140 - hours / 28 + (r() - 0.5) * 2), 1, 5)}`;
    }],
  ["llm-evals", "trial",
    "Dil modeli değerlendirme sonuçlarını karşılaştır. Model başına ortalama puanı, yanıt süresini ve doğru yanıt başına maliyeti hesapla. Modeller hangi görev türünde ayrışıyor, puan farkı ne kadar güvenilir? Göreve göre hangi modelin kullanılacağını gösteren bir yönlendirme kuralı yaz.",
    "Compare language-model evaluation results. For each model compute the average score, the response time and the cost per correct answer. On which kind of task do the models differ, and how reliable is the gap? Write a routing rule that says which model to use for which task.",
    "case_id,model,task,score,latency_sec,tokens_out,cost_usd",
    (r, i) => {
      const [name, skill, price] = any(r, [["small", 0.58, 0.2], ["medium", 0.7, 0.9], ["large", 0.8, 4.5]]);
      const tokens = int(r, 40, 1500);
      return `${i + 1},${name},${any(r, ["code", "math", "summary", "translate", "extract"])},${clamp(skill + (r() - 0.5) * 0.5, 0, 1).toFixed(2)},${(0.4 + tokens / (name === "small" ? 160 : name === "medium" ? 90 : 45)).toFixed(2)},${tokens},${((tokens * price) / 1e6 + r() * 0.0004).toFixed(6)}`;
    }],
  ["training-run", "series",
    "Bir modelin eğitim günlüğünü incele. Eğitim ve doğrulama kaybının ne zaman ayrıştığını, öğrenme oranı değişimlerinin etkisini ve sıçramaları bul. Aşırı öğrenme nerede başlıyor, eğitim hangi adımda durdurulmalıydı? Bir sonraki koşu için ayar öner.",
    "Examine the training log of a model. Find when training and validation loss part ways, the effect of learning-rate changes and the spikes. Where does overfitting start, and at which step should training have stopped? Recommend settings for the next run.",
    "step,train_loss,val_loss,learning_rate,grad_norm,tokens_per_sec",
    (r, i) => {
      const x = i / 260;
      const train = 0.62 + 2.9 * Math.exp(-x * 1.4) + (r() - 0.5) * 0.09 + (r() < 0.006 ? 0.8 : 0);
      return `${i * 50},${(train - x * 0.05).toFixed(4)},${(train + 0.04 + Math.max(0, x - 1.9) ** 2 * 0.055 + r() * 0.03).toFixed(4)},${(3e-4 * (i < 40 ? (i + 1) / 40 : 0.5 + 0.5 * Math.cos(Math.min(1, x / 5) * Math.PI))).toExponential(2)},${(0.3 + r() ** 3 * 4).toFixed(3)},${int(r, 41000, 52000)}`;
    }],
  ["network-traffic", "series",
    "Bir ofis ağının trafik kayıtlarını analiz et. Bant genişliğinin dolduğu saatleri, paket kaybının gecikmeyle ilişkisini ve olağan dışı çıkışları bul. Hattı büyütmek mi, trafiği önceliklendirmek mi daha mantıklı? Sayılarla karşılaştır.",
    "Analyse the traffic records of an office network. Find the hours when the bandwidth fills up, how packet loss relates to latency and any unusual outbound traffic. Is it wiser to widen the line or to prioritise traffic? Compare with numbers.",
    "time,inbound_mbps,outbound_mbps,latency_ms,packet_loss_pct,active_devices",
    (r, i) => {
      const h = (i / 4) % 24;
      const work = h > 8 && h < 18 ? 1 : 0.18;
      const inbound = clamp(work * 640 * (0.5 + r() * 0.8), 6, 940);
      return `${when(Date.UTC(2025, 10, 10), i, 15)},${inbound.toFixed(1)},${(inbound * (0.1 + r() * 0.2) + (r() < 0.01 ? 380 : 0)).toFixed(1)},${(6 + (inbound / 940) ** 5 * 130 + r() * 5).toFixed(1)},${((inbound / 940) ** 7 * 3.4 * r()).toFixed(2)},${Math.round(work * 210 * (0.8 + r() * 0.4))}`;
    }],

  // --- marketing and media ---
  ["ad-campaigns", "items",
    "Reklam kampanyalarını karşılaştır. Kanal başına tıklama oranını, müşteri edinme maliyetini ve reklam harcamasının getirisini hesapla. Bütçe artınca verimi düşen kampanyaları bul ve aynı toplam bütçeyi daha çok satış getirecek biçimde yeniden dağıt.",
    "Compare advertising campaigns. Compute the click-through rate, the cost per customer and the return on ad spend for each channel. Find campaigns whose efficiency falls as the budget grows and redistribute the same total budget so that it brings more sales.",
    "campaign_id,channel,impressions,clicks,spend_eur,conversions,revenue_eur",
    (r, i) => {
      const views = Math.round(10 ** (3.2 + r() * 2.6));
      const clicks = Math.round(views * (0.004 + r() ** 2 * 0.05));
      const won = Math.round(clicks * (0.005 + r() * 0.07));
      return `A${i + 1},${any(r, ["search", "social", "video", "display", "partner"])},${views},${clicks},${(clicks * (0.12 + r() * 1.5) + 5).toFixed(2)},${won},${(won * (18 + r() * 75)).toFixed(2)}`;
    }],
  ["newsletter", "series",
    "Bir e-posta bülteninin gönderimlerini incele. Açılma, tıklama ve ayrılma oranlarını hesapla; konu satırı uzunluğu, gün ve saatin etkisini ayır. Abone kaybını artırmadan geliri büyütecek gönderim sıklığını öner.",
    "Examine the sends of an e-mail newsletter. Compute open, click and unsubscribe rates and separate the effects of subject length, weekday and hour. Recommend the sending frequency that grows revenue without losing more subscribers.",
    "date,hour,subject_chars,recipients,opens,clicks,unsubscribes,revenue_eur",
    (r, i, s) => {
      s.list = Math.round((s.list ?? 21000) * (1.001 + (r() - 0.45) * 0.006));
      const len = int(r, 14, 98);
      const opens = Math.round(s.list * (0.34 - Math.abs(len - 42) * 0.002 + (r() - 0.5) * 0.1));
      const clicks = Math.round(opens * (0.04 + r() * 0.13));
      return `${day(Date.UTC(2023, 0, 2), i)},${any(r, [8, 9, 12, 17, 20])},${len},${s.list},${opens},${clicks},${Math.round(s.list * r() * 0.004)},${(clicks * (0.4 + r() * 2.2)).toFixed(2)}`;
    }],
  ["social-posts", "events",
    "Bir sosyal medya hesabının gönderilerini analiz et. Etkileşim oranını biçim, saat ve uzunluğa göre hesapla; az görülüp çok etkileşim alan gönderileri bul. Yeni takipçi getiren gönderilerin ortak yanı ne? Bir haftalık paylaşım planı çıkar.",
    "Analyse the posts of a social-media account. Compute the engagement rate by format, hour and length, and find posts that were seen little but engaged with a lot. What do the posts that bring new followers have in common? Work out a posting plan for a week.",
    "post_id,format,hour,characters,views,likes,reposts,replies,new_followers",
    (r, i) => {
      const views = Math.round(10 ** (2.2 + r() * 2.7));
      const pull = r() ** 2;
      return `${i + 1},${any(r, ["text", "image", "video", "thread", "poll"])},${int(r, 7, 23)},${int(r, 20, 900)},${views},${Math.round(views * (0.008 + pull * 0.07))},${Math.round(views * pull * 0.018)},${Math.round(views * pull * 0.012)},${Math.round(views * pull * 0.004 * r())}`;
    }],
  ["video-retention", "items",
    "Bir video kanalının içeriklerini değerlendir. İzlenme süresini, tıklanma oranını ve videonun nerede bırakıldığını hesapla. İyi başlığı olup izleyiciyi tutamayan videolarla tersini ayır. Sıradaki beş video için konu, uzunluk ve ilk 30 saniye önerisi yaz.",
    "Evaluate the content of a video channel. Compute the watch time, the click-through rate and where viewers leave. Separate videos with a good title that lose their viewers from the opposite case. Suggest topic, length and first 30 seconds for the next five videos.",
    "video_id,topic,length_min,views,click_rate_pct,avg_watched_pct,subscribers_gained",
    (r, i) => {
      const min = 1.5 + r() ** 1.5 * 42;
      const views = Math.round(10 ** (2.4 + r() * 2.8));
      return `${i + 1},${any(r, ["guide", "news", "review", "interview", "live"])},${min.toFixed(1)},${views},${num(r, 1.1, 13.5, 1)},${clamp(72 - min * 0.95 + (r() - 0.5) * 24, 6, 96).toFixed(1)},${Math.round(views * r() ** 2 * 0.02)}`;
    }],
  ["survey", "items",
    "Bir müşteri anketinin sonuçlarını incele. Net tavsiye skorunu, yaş grubu ve ürüne göre memnuniyeti hesapla. Tavsiye puanını en çok hangi alt puan belirliyor? Anketi dolduranların yanlılığı sonucu nasıl etkilemiş olabilir? Yönetime üç cümlelik sonuç yaz.",
    "Examine the results of a customer survey. Compute the net promoter score and satisfaction by age group and product. Which sub-score decides the recommendation most? How might the bias of those who answered affect the result? Write a three-sentence conclusion for the management.",
    "respondent,age_group,product,recommend_0_10,price_1_5,quality_1_5,support_1_5",
    (r, i) => {
      const q = int(r, 1, 5);
      const s = int(r, 1, 5);
      return `${i + 1},${any(r, ["18-24", "25-34", "35-44", "45-54", "55+"])},${any(r, ["app", "card", "device"])},${clamp(Math.round(q * 1.3 + s * 0.6 + r() * 2.4 - 0.6), 0, 10)},${int(r, 1, 5)},${q},${s}`;
    }],
  ["search-queries", "items",
    "Bir sitenin arama motorundaki sorgularını incele. Sıralamaya göre beklenen tıklanma oranını kur, bunun altında kalan sorguları ve kaçan ziyareti hesapla. Küçük bir iyileştirmeyle ilk üçe girebilecek sorguları bul ve içerik önceliğini yaz.",
    "Examine a site's queries in a search engine. Build the click-through rate expected at each position and compute the queries that fall short and the visits missed. Find queries that a small improvement could lift into the top three, and write the content priorities.",
    "query_id,impressions,clicks,avg_position,words,has_page,competition",
    (r, i) => {
      const position = 1 + r() ** 1.6 * 48;
      const shown = Math.round(10 ** (1.3 + r() * 3.4));
      return `Q${i + 1},${shown},${Math.round(shown * (0.31 / position ** 1.05) * (0.4 + r()))},${position.toFixed(1)},${int(r, 1, 8)},${r() < 0.7 ? 1 : 0},${num(r, 0, 1)}`;
    }],
  ["podcast", "series",
    "Bir podcast'in bölümlerini analiz et. İlk hafta dinlenmesini, tamamlanma oranını ve büyüme hızını hesapla; konuk, süre ve yayın gününün etkisini ayır. Reklam için en uygun dakika hangisi? Sıradaki sezon için plan öner.",
    "Analyse the episodes of a podcast. Compute the first-week listens, the completion rate and the growth rate, and separate the effects of guests, length and release day. Which minute suits an advert best? Suggest a plan for the next season.",
    "date,episode,length_min,guest,downloads_7d,completed_pct,new_followers,drop_minute",
    (r, i) => {
      const min = int(r, 12, 118);
      const guest = r() < 0.45 ? 1 : 0;
      const got = Math.round((420 + i * 3.1) * (1 + guest * 0.28) * (0.65 + r() * 0.7));
      return `${day(Date.UTC(2020, 0, 3), i * 2)},${i + 1},${min},${guest},${got},${clamp(88 - min * 0.42 + (r() - 0.5) * 18, 9, 97).toFixed(1)},${Math.round(got * r() * 0.05)},${Math.round(min * (0.2 + r() * 0.7))}`;
    }],

  // --- education, sport and games ---
  ["exam-scores", "items",
    "Bir okulun sınav sonuçlarını incele. Derslere göre ortalamayı ve dağılımı, derslerin birbiriyle ilişkisini ve çalışma süresi ile devamsızlığın etkisini hesapla. Desteğe ihtiyacı olan öğrencileri hangi ölçütle bulurdun? Etiketlemeden, yapıcı bir plan öner.",
    "Examine the exam results of a school. Compute the average and spread per subject, how subjects relate and the effect of study time and absence. By which measure would you find the students who need support? Suggest a constructive plan that does not label anyone.",
    "student_id,maths,science,language,study_hours_week,absences,class",
    (r, i) => {
      const study = r() * 16;
      const away = Math.floor(r() ** 2 * 22);
      const base = 44 + study * 2.3 - away * 0.9;
      const mark = () => clamp(Math.round(base + (r() - 0.5) * 34), 3, 100);
      return `${i + 1},${mark()},${mark()},${mark()},${study.toFixed(1)},${away},${any(r, ["9A", "9B", "10A", "10B"])}`;
    }],
  ["online-course", "items",
    "Çevrim içi bir kursun öğrenci kayıtlarını analiz et. Dersi bitirme oranını, en çok hangi bölümde bırakıldığını ve ilk hafta davranışının sonucu ne kadar belirlediğini hesapla. Bırakmak üzere olanları erken gösteren bir kural kur ve doğruluğunu ölç.",
    "Analyse the student records of an online course. Compute the completion rate, the chapter where most people leave and how far the first week's behaviour decides the outcome. Build a rule that shows early who is about to leave and measure how accurate it is.",
    "learner_id,videos_week1,quiz_avg,forum_posts,last_chapter,hours_total,finished",
    (r, i) => {
      const week = int(r, 0, 14);
      const quiz = clamp(38 + week * 2.6 + (r() - 0.5) * 40, 0, 100);
      const done = r() < clamp((week * 3 + quiz * 0.5) / 100, 0.02, 0.95) ? 1 : 0;
      return `${i + 1},${week},${quiz.toFixed(1)},${Math.floor(r() ** 3 * 30)},${done ? 12 : int(r, 1, 11)},${(week * 0.8 + r() * 24).toFixed(1)},${done}`;
    }],
  ["football", "events",
    "Bir futbol liginin maç istatistiklerini incele. Şut kalitesine göre beklenen golü hesapla, beklenenden çok ve az gol atan taraflarda şansın payını tartış. Ev sahibi olmak kaç puan değerinde? Sonucu en iyi açıklayan iki istatistiği bul.",
    "Examine the match statistics of a football league. Compute expected goals from the quality of the shots and discuss the share of luck where teams scored more or fewer. How many points is playing at home worth? Find the two statistics that explain the result best.",
    "match_id,home_goals,away_goals,home_shots_on,away_shots_on,home_possession_pct,home_cards,away_cards",
    (r, i) => {
      const a = int(r, 1, 11);
      const b = int(r, 0, 9);
      const goals = (n) => Array.from({ length: n }, () => (r() < 0.3 ? 1 : 0)).reduce((x, y) => x + y, 0);
      return `${i + 1},${goals(a)},${goals(b)},${a},${b},${clamp(50 + (a - b) * 1.7 + (r() - 0.5) * 22, 22, 78).toFixed(0)},${int(r, 0, 5)},${int(r, 0, 6)}`;
    }],
  ["basketball", "items",
    "Basketbol oyuncularının verimliliğini karşılaştır. Dakika başına katkıyı, gerçek şut yüzdesini ve top kaybı oranını hesapla. Az süre alıp yüksek katkı veren oyuncuları bul. Sabit bir maaş bütçesiyle beş kişilik en dengeli takımı kur.",
    "Compare the efficiency of basketball players. Compute the contribution per minute, the true shooting percentage and the turnover rate. Find players who contribute a lot in little time. Build the most balanced five-player team within a fixed salary budget.",
    "player_id,position,minutes,points,rebounds,assists,turnovers,shots,salary_k",
    (r, i) => {
      const min = 5 + r() * 32;
      const shots = min * (0.25 + r() * 0.28);
      const points = shots * (0.75 + r() * 0.65);
      return `${i + 1},${any(r, ["guard", "guard", "forward", "forward", "center"])},${min.toFixed(1)},${points.toFixed(1)},${(min * r() * 0.36).toFixed(1)},${(min * r() ** 2 * 0.3).toFixed(1)},${(min * r() * 0.11).toFixed(1)},${shots.toFixed(1)},${Math.round(60 + points * 28 * (0.6 + r()))}`;
    }],
  ["running-log", "series",
    "Bir koşucunun antrenman günlüğünü incele. Haftalık mesafe artışını, nabza göre temponun gelişimini ve dinlenmenin etkisini hesapla. Yüklenmenin fazla olduğu haftaları göster ve on kilometre yarışı için sekiz haftalık genel bir plan taslağı yaz.",
    "Examine a runner's training log. Compute the weekly growth in distance, how pace develops for a given heart rate and the effect of rest. Show the weeks with too much load and draft a general eight-week plan for a ten-kilometre race.",
    "date,distance_km,duration_min,avg_heart_rate,elevation_m,sleep_h,temperature_c",
    (r, i) => {
      const km = r() < 0.18 ? 14 + r() * 9 : 4 + r() * 8;
      const pace = 6.3 - Math.min(1.1, i * 0.0016) + (r() - 0.5) * 0.7;
      return `${day(Date.UTC(2022, 0, 3), i)},${km.toFixed(1)},${(km * pace).toFixed(1)},${Math.round(171 - pace * 4 + km * 0.7 + (r() - 0.5) * 12)},${Math.round(km * r() * 17)},${num(r, 5, 9, 1)},${num(r, -2, 33, 1)}`;
    }],
  ["chess", "events",
    "Satranç oyunlarını analiz et. Açılışa göre beyazın kazanma oranını ve puan farkına göre beklenen sonucu hesapla, beklenenden iyi giden açılışları bul. Oyunlar en çok süre baskısından mı, hatalı hamleden mi kaybediliyor? Çalışma önerisi yaz.",
    "Analyse chess games. Compute white's score by opening and the result expected from the rating gap, and find openings that do better than expected. Are games lost more to time pressure or to blunders? Write a recommendation for training.",
    "game_id,white_rating,black_rating,opening,moves,blunders_white,blunders_black,result,ended_by",
    (r, i) => {
      const w = int(r, 900, 2300);
      const b = clamp(w + Math.round((r() - 0.5) * 420), 850, 2400);
      const p = 1 / (1 + 10 ** ((b - w - 35) / 400));
      const x = r();
      const result = x < p * 0.92 ? "1-0" : x < p * 0.92 + 0.08 ? "draw" : "0-1";
      return `${i + 1},${w},${b},${any(r, ["sicilian", "italian", "french", "caro-kann", "queens gambit", "london"])},${int(r, 12, 96)},${int(r, 0, 5)},${int(r, 0, 5)},${result},${any(r, result === "draw" ? ["agreement", "repetition", "stalemate"] : ["mate", "resign", "resign", "time"])}`;
    }],
  ["game-economy", "series",
    "Bir oyunun içindeki ekonomiyi incele. Günlük üretilen ve harcanan altını, enflasyonu ve eşya fiyatlarının gidişini hesapla. Ekonomi ne zaman dengeden çıkmış, hangi güncelleme etkilemiş? Oyuncuyu küstürmeden parayı dolaşımdan çeken iki yol öner.",
    "Examine the economy inside a game. Compute the gold created and spent each day, the inflation and how item prices move. When did the economy lose its balance and which update caused it? Propose two ways to take gold out of circulation without upsetting players.",
    "date,active_players,gold_created,gold_spent,sword_price,potion_price,update_released",
    (r, i, s) => {
      const players = Math.round(8200 + 2600 * Math.sin(i / 58) + (r() - 0.5) * 1500);
      const patch = r() < 0.02 ? 1 : 0;
      s.k = clamp((s.k ?? 1) + (patch ? (r() - 0.4) * 0.3 : 0), 0.8, 1.6);
      const made = Math.round(players * (410 + r() * 60) * s.k);
      const spent = Math.round(players * (400 + r() * 70));
      s.pool = Math.max(4e7, (s.pool ?? 9e7) + made - spent);
      return `${day(Date.UTC(2024, 2, 1), i)},${players},${made},${spent},${Math.round(s.pool / 21000 + r() * 260)},${Math.round(s.pool / 1.5e6 + r() * 9)},${patch}`;
    }],

  // --- work, places and science ---
  ["call-center", "series",
    "Bir çağrı merkezinin yarım saatlik kayıtlarını incele. Bekleme süresini, vazgeçme oranını ve temsilci başına yükü hesapla. Çağrıların yüzde sekseninin 20 saniyede yanıtlanması için her dilimde kaç temsilci gerekir? Vardiya planı öner.",
    "Examine the half-hourly records of a call centre. Compute the waiting time, the share of callers who give up and the load per agent. How many agents does each slot need so that eighty per cent of calls are answered within 20 seconds? Suggest a shift plan.",
    "time,calls,agents,avg_wait_sec,abandoned,avg_talk_sec,resolved_first_call_pct",
    (r, i) => {
      const h = 8 + ((i * 0.5) % 12);
      const calls = Math.round((44 + 60 * Math.exp(-((h - 11) ** 2) / 7)) * (0.75 + r() * 0.5));
      const agents = int(r, 8, 21);
      const load = (calls * 280) / (agents * 1800);
      const wait = clamp(load ** 6 * 130 + r() * 16, 1, 900);
      return `${when(Date.UTC(2025, 8, 1, 8), Math.floor(i / 24) * 48 + (i % 24), 30)},${calls},${agents},${wait.toFixed(0)},${Math.round(calls * Math.min(0.5, wait / 1100))},${int(r, 170, 420)},${num(r, 58, 91, 1)}`;
    }],
  ["hiring", "items",
    "Bir şirketin işe alım sürecini değerlendir. Aşamalara göre geçiş oranlarını, pozisyon başına süreyi ve başvuru kaynağına göre işe alma maliyetini hesapla. Süreç en çok nerede tıkanıyor? İyi adayları kaybetmeden süreyi kısaltacak değişiklikleri yaz.",
    "Evaluate a company's hiring process. Compute the pass rate of each stage, the time per position and the cost per hire by source of application. Where does the process get stuck most? Write the changes that would shorten it without losing good candidates.",
    "position_id,department,applicants,screened,interviewed,offers,hired,days_open,source_cost_eur",
    (r, i) => {
      const all = int(r, 12, 480);
      const screened = Math.round(all * (0.12 + r() * 0.4));
      const met = Math.round(screened * (0.2 + r() * 0.4));
      const offers = Math.min(met, int(r, 0, 5));
      return `${i + 1},${any(r, ["sales", "engineering", "support", "finance", "design"])},${all},${screened},${met},${offers},${Math.round(offers * r())},${int(r, 9, 140)},${int(r, 0, 5200)}`;
    }],
  ["housing", "items",
    "Ev satış ilanlarını incele. Metrekare fiyatını yaş, kat, merkeze uzaklık ve oda sayısına göre açıklayan basit bir model kur. Modelin gösterdiği değerin çok altında ya da üstünde ilanları bul. Bütçesi sınırlı bir alıcı için en iyi on ilanı gerekçesiyle sırala.",
    "Examine house listings. Build a simple model that explains the price per square metre by age, floor, distance to the centre and number of rooms. Find listings priced far below or above what the model shows. Rank the ten best listings for a buyer with a limited budget, with reasons.",
    "listing_id,area_m2,rooms,age_years,floor,distance_km,price_k_eur,days_listed",
    (r, i) => {
      const area = int(r, 38, 240);
      const age = int(r, 0, 55);
      const km = 0.3 + r() * 27;
      return `${i + 1},${area},${clamp(Math.round(area / 34 + r()), 1, 7)},${age},${int(r, 0, 14)},${km.toFixed(1)},${((area * (3900 - age * 21 - km * 68) * (0.76 + r() * 0.5)) / 1000).toFixed(1)},${int(r, 1, 260)}`;
    }],
  ["hotel-bookings", "events",
    "Bir otelin rezervasyon kayıtlarını analiz et. İptal oranını erken rezervasyon süresi, kanal ve fiyata göre hesapla. Kaç oda fazladan satılırsa boş kalan odalar azalır ama misafir açıkta kalmaz? Mevsime göre fiyat önerisi yaz.",
    "Analyse the booking records of a hotel. Compute the cancellation rate by lead time, channel and price. How many rooms can be overbooked so that fewer stay empty while no guest is turned away? Write a price recommendation by season.",
    "booking_id,arrival,nights,lead_days,channel,price_night_eur,guests,cancelled",
    (r, i) => {
      const lead = Math.round(r() ** 2 * 260);
      const channel = any(r, ["direct", "agency", "website", "website"]);
      return `${i + 1},${day(Date.UTC(2025, 0, 1), int(r, 0, 364))},${int(r, 1, 12)},${lead},${channel},${num(r, 48, 260)},${int(r, 1, 5)},${r() < clamp(0.06 + lead * 0.0016 + (channel === "website" ? 0.12 : 0), 0, 0.75) ? 1 : 0}`;
    }],
  ["machine-vibration", "series",
    "Bir makinenin titreşim ve sıcaklık kayıtlarını incele. Normal çalışma aralığını belirle, arızadan önceki değişimi ve kaç saat önceden görülebildiğini hesapla. Erken uyarı için bir eşik seç; yanlış alarm ile kaçırılan arıza arasındaki dengeyi sayıyla göster.",
    "Examine the vibration and temperature records of a machine. Set the normal working range and compute the change before a failure and how many hours ahead it can be seen. Choose an early-warning threshold and show with numbers the balance between false alarms and missed failures.",
    "time,vibration_mms,bearing_temp_c,rpm,load_pct,stopped",
    (r, i, s) => {
      s.wear = (s.wear ?? 0) + r() * 0.011;
      const down = s.wear > 2.2 && r() < 0.12 ? 1 : 0;
      const line = `${when(Date.UTC(2025, 7, 1), i, 30)},${(1.3 + s.wear ** 2 * 1.2 + r() * 0.7).toFixed(2)},${(47 + s.wear * 11 + r() * 5).toFixed(1)},${int(r, 1455, 1500)},${num(r, 40, 98, 1)},${down}`;
      if (down) s.wear = 0;
      return line;
    }],
  ["quality-control", "series",
    "Bir üretim hattının ölçüm kayıtlarını istatistiksel olarak değerlendir. Ortalama ve yayılımı, Cp ve Cpk değerlerini hesapla, kontrol sınırlarını aşan ve kayma gösteren grupları bul. Parça sınırları 24,90–25,10 mm ise kaç parça hurda olur? Düzeltme öner.",
    "Evaluate the measurements of a production line statistically. Compute the mean and spread and the Cp and Cpk values, and find groups that break the control limits or drift. If the part limits are 24.90–25.10 mm, how many parts are scrap? Suggest a correction.",
    "sample,shift,machine,diameter_mm,surface_um,temperature_c,tool_age_h",
    (r, i, s) => {
      s.tool = (s.tool ?? 0) + 0.2;
      if (s.tool > 48) s.tool = 0;
      return `${i + 1},${"ABC"[Math.floor(i / 40) % 3]},M${(i % 4) + 1},${(24.985 + s.tool * 0.0012 + (i % 4 === 2 ? 0.018 : 0) + (r() + r() + r() - 1.5) * 0.05).toFixed(3)},${num(r, 0.6, 2.9)},${num(r, 18, 27, 1)},${s.tool.toFixed(1)}`;
    }],
  ["light-curve", "series",
    "Bir yıldızın parlaklık ölçümlerini incele. Düzenli aralıklarla tekrarlanan küçük sönükleşmeleri ara, dönemini, derinliğini ve süresini hesapla. Bu iz bir gezegen geçişi olabilir mi, yoksa gürültü mü? Derinlikten gezegenin yıldıza göre boyutunu tahmin et ve belirsizliği yaz.",
    "Examine the brightness measurements of a star. Look for small dips that repeat at regular intervals and compute their period, depth and duration. Could this be a planet passing in front, or is it noise? Estimate the planet's size relative to the star from the depth and state the uncertainty.",
    "time_days,relative_flux,error,airmass,background",
    (r, i, s) => {
      s.period ??= 2.1 + r() * 3;
      const t = i * 0.0208;
      const inside = Math.abs(((t + s.period / 2) % s.period) - s.period / 2) < 0.055;
      return `${t.toFixed(4)},${(1 - (inside ? 0.0104 : 0) + (r() + r() - 1) * 0.0026).toFixed(5)},${num(r, 0.0011, 0.0024, 5)},${num(r, 1, 2.1)},${int(r, 180, 420)}`;
    }],
  ["reaction-rate", "trial",
    "Bir kimyasal tepkimenin hız ölçümlerini değerlendir. Tepkime derecesini ve hız sabitini hesapla, Arrhenius bağıntısıyla etkinleşme enerjisini bul. Ölçüm hatası sonucu ne kadar etkiliyor? Modelle uyuşmayan deneyleri göster ve tekrarlanması gerekenleri seç.",
    "Evaluate rate measurements of a chemical reaction. Compute the order of the reaction and the rate constant, and find the activation energy with the Arrhenius relation. How much does the measurement error affect the result? Show the runs that do not fit the model and choose those to repeat.",
    "run,temperature_k,conc_a_mol_l,conc_b_mol_l,rate_mol_l_s,ph,repeat",
    (r, i) => {
      const k = 283 + (i % 9) * 5;
      const a = any(r, [0.05, 0.1, 0.2, 0.4]);
      const b = any(r, [0.05, 0.1, 0.2]);
      return `${i + 1},${k},${a},${b},${(4.1e8 * Math.exp(-52000 / (8.314 * k)) * a * b ** 0.5 * (0.93 + r() * 0.14) * (r() < 0.02 ? 1.7 : 1)).toExponential(3)},${num(r, 6.8, 7.3)},${(Math.floor(i / 9) % 3) + 1}`;
    }],
  ["museum-visitors", "series",
    "Bir müzenin ziyaretçi kayıtlarını analiz et. Gün, hava ve özel sergiye göre ziyaretçi sayısını, bilet gelirini ve gişe kuyruğunu hesapla. Ücretsiz gün gerçekten yeni ziyaretçi getiriyor mu? Personel ve sergi takvimi için öneri yaz.",
    "Analyse the visitor records of a museum. Compute visitors by day, weather and special exhibition, the ticket income and the queue at the desk. Does the free day really bring new visitors? Write recommendations for the staff and the exhibition calendar.",
    "date,visitors,free_day,special_exhibition,rain,ticket_income_eur,max_queue_min,shop_sales_eur",
    (r, i) => {
      const d = i % 7;
      const free = i % 30 === 6 ? 1 : 0;
      const special = Math.floor(i / 60) % 3 === 1 ? 1 : 0;
      const rain = r() < 0.3 ? 1 : 0;
      const n = Math.round((310 + (d > 4 ? 330 : 0)) * (1 + free * 0.8 + special * 0.35 + rain * 0.15) * (0.75 + r() * 0.5));
      return `${day(Date.UTC(2023, 0, 2), i)},${n},${free},${special},${rain},${free ? "0.00" : (n * (7.2 + r() * 1.6)).toFixed(2)},${Math.round((n / 60) * (0.6 + r()))},${(n * (0.9 + r() * 2.4)).toFixed(2)}`;
    }],
];

/** Every task a session can send: the weather station, then the others with malto's spread evenly among ours. */
export const TASKS = [
  { id: "weather", kind: "series", question: DATA_QUESTION, followUps: FOLLOW_UPS, build: dataPrompt },
  ...spread(OUR_TASKS, MALTO_TASKS).map(([id, kind, tr, en, header, row]) => ({
    id, kind, question: { tr, en }, header, row,
    build: (lang, tokens, seed) => tablePrompt({ tr, en }[lang] ?? tr, header, row, tokens, seed),
  })),
];

/** `few` spread evenly among `many`, both in their own order. */
function spread(many, few) {
  const all = [...many.map((x, i) => [(i + 0.5) / many.length, x]), ...few.map((x, i) => [(i + 0.5) / few.length, x])];
  return all.sort((a, b) => a[0] - b[0]).map(([, x]) => x);
}

/** The task of the `n`th session (any whole number; the list repeats). */
export const taskAt = (n) => TASKS[((Math.trunc(Number(n) || 0) % TASKS.length) + TASKS.length) % TASKS.length];

/** Where a wallet starts in the list, so wallets do not all send the same task at the same time. */
export const taskOffset = (address) => [...String(address)].reduce((n, ch) => (n * 31 + ch.codePointAt(0)) % 99991, 7) % TASKS.length;

/** A task in one sentence, for the screen. */
export const taskSummary = (task, lang) => (task.question[lang] ?? task.question.tr).split(/(?<=[.!?])\s/)[0];

/**
 * How many tokens Qwen's tokenizer makes of a text, roughly: every digit is a token of its own and punctuation mostly
 * one each, while a word takes about one token per four letters (fewer per letter outside plain Latin). Tables of words
 * are therefore shorter in tokens than in characters. The receipts correct it after the first turn.
 */
export function estimateTokens(text) {
  let n = 0;
  for (const [part] of String(text ?? "").matchAll(/\p{N}|[^\r\n\p{L}\p{N}]?\p{L}+| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+/gu)) {
    if (/\p{L}/u.test(part)) n += Math.max(1, Math.ceil(part.length / (/^[\x20-\x7e]+$/.test(part) ? 4.4 : 2.8)));
    else if (/^\s+$/.test(part)) n += 1;
    else n += Math.max(1, Math.ceil(part.replace(/[\r\n]+/g, "").length / 2));
  }
  return n;
}

/** The question, then rows of its table until the text is about `tokens` long: the same seed gives the same table. */
function tablePrompt(question, header, row, tokens, seed) {
  const r = seeded(seed);
  const state = {}; // for rows that follow from the one before
  const head = `${question}\n\n${header}\n`;
  const rows = [];
  let total = estimateTokens(head);
  for (let i = 0; total < tokens; i++) {
    const line = row(r, i, state);
    total += estimateTokens(line) + 1; // its newline
    if (total > tokens && rows.length > 0) break;
    rows.push(line);
  }
  return head + rows.join("\n");
}

/** Questions that fit any of the tables. */
const GENERAL_FOLLOW_UPS = {
  tr: [
    "Bu verideki en önemli üç bulguyu sayılarla özetle.",
    "Her sayısal sütun için en küçük, en büyük ve ortalama değeri kısa bir tabloda ver.",
    "Aykırı ya da hatalı görünen satırları bul; her biri için satırı, değeri ve neden şüpheli olduğunu yaz.",
    "Tablodaki iki sütun arasında en güçlü ilişkiyi bul ve sayılarla açıkla.",
    "Tabloyu iki yarıya böl ve iki yarı arasındaki en belirgin farkları karşılaştır.",
    "En yüksek ve en düşük beş satırı, seçtiğin bir ölçüte göre listele ve ölçütü açıkla.",
    "Yukarıdaki sonuçlarından birini yeniden hesapla ve doğrula; bir fark bulursan düzelt.",
    "Bu verilere göre uygulanabilir iki öneri ver ve her birinin beklenen etkisini belirt.",
    "Bu sonuçların ne kadar güvenilir olduğunu tartış: veri eksikleri, varsayımlar ve sınırlar.",
    "Bulguları konuya yabancı birine üç cümleyle anlat.",
    "Bu veriyle cevaplanamayacak önemli bir soru yaz ve hangi ek verinin gerektiğini belirt.",
    "Kategorik bir sütun varsa gruplar arasında ortalamaları karşılaştır; yoksa satırları üç eşit dilime ayırıp karşılaştır.",
    "Değişkenliği en yüksek sütunu bul ve nedenini veriye dayanarak yorumla.",
    "Bu analizi bir rapor olarak üç başlıkla özetle: önemli sayılar, bulgular ve öneriler.",
    "Bu tabloya eklenmesi en çok işe yarayacak yeni sütun hangisi olurdu? Mevcut sütunlardan nasıl hesaplanacağını yaz.",
    "İlk analizinde gözden kaçan bir ayrıntı bul ve sonucu değiştirip değiştirmediğini söyle.",
    "Bu veriden çıkarılması kolay ama yanlış olacak bir sonuç yaz ve neden yanlış olduğunu göster.",
    "Bir yönetici bu tabloya bakıp tek karar verecek olsa hangisi olmalı? Gerekçesini iki sayıyla destekle.",
    "Sonuçlarını izlemek için üç gösterge seç; her biri için bugünkü değeri ve hedefi yaz.",
    "En şaşırtıcı bulgunu seç ve tersini savunan bir itiraz yaz; sonra veriyle cevapla.",
  ],
  en: [
    "Summarise the three most important findings in this data with numbers.",
    "Give the smallest, largest and average value of each numeric column in a short table.",
    "Find rows that look like outliers or errors; for each give the row, the value and why it looks wrong.",
    "Find the strongest relationship between two columns of the table and explain it with numbers.",
    "Split the table into two halves and compare the clearest differences between them.",
    "List the five highest and five lowest rows by a measure you choose, and explain the measure.",
    "Recalculate and check one of your results above; correct it if you find a difference.",
    "Give two practical recommendations from this data and the effect you expect of each.",
    "Discuss how reliable these results are: gaps in the data, assumptions and limits.",
    "Explain the findings to someone new to the subject in three sentences.",
    "Name one important question this data cannot answer and the extra data it would need.",
    "If there is a categorical column, compare the averages between its groups; otherwise split the rows into three equal parts and compare them.",
    "Find the column with the most variation and explain the reason from the data.",
    "Sum up this analysis as a report with three headings: key numbers, findings and recommendations.",
    "Which new column would help this table most? Write how to compute it from the existing ones.",
    "Find a detail your first analysis missed and say whether it changes the result.",
    "Write a conclusion that would be easy to draw from this data but wrong, and show why it is wrong.",
    "If a manager looked at this table to make a single decision, which should it be? Support it with two numbers.",
    "Choose three indicators to follow your results; give today's value and a target for each.",
    "Pick your most surprising finding and write an objection to it; then answer it with the data.",
  ],
};

/** Questions for one kind of table: values over time, things to compare, single events, experiments. */
const KIND_FOLLOW_UPS = {
  series: {
    tr: [
      "En hızlı yükseliş ve en hızlı düşüş hangi dönemde? Başlangıcını, bitişini ve değişimi sayıyla yaz.",
      "Düzenli tekrar eden bir örüntü var mı? Varsa hangi saat ya da günlerde, ne büyüklükte?",
      "Son bölümdeki gidişe bakarak bir sonraki dönem için gerekçeli bir tahmin ver ve belirsizliğini belirt.",
      "Yedi satırlık hareketli ortalamayı ham değerlerle karşılaştır: gördüğün değişim gerçek mi, gürültü mü?",
      "Kesintisiz süren en uzun artış ya da düşüş dizisini bul; başlangıcını ve uzunluğunu yaz.",
      "Alarm kuralı olarak kullanılacak bir eşik belirle ve eşiğin aşıldığı ilk beş zamanı listele.",
      "Bir sütundaki değişim başka bir sütuna gecikmeyle mi yansıyor? Tablodan bir örnekle göster.",
      "İlk elli satırı son elli satırla karşılaştır: ne değişmiş, ne aynı kalmış?",
    ],
    en: [
      "In which period is the fastest rise and in which the fastest fall? Give the start, the end and the change in numbers.",
      "Is there a pattern that repeats regularly? If so, at which hours or days, and how large is it?",
      "From the most recent stretch, give a reasoned forecast for the next period and state its uncertainty.",
      "Compare a seven-row moving average with the raw values: is the change you see real or noise?",
      "Find the longest unbroken run of increases or decreases; give its start and length.",
      "Set a threshold to use as an alarm rule and list the first five times it was passed.",
      "Does a change in one column show up in another with a delay? Show it with an example from the table.",
      "Compare the first fifty rows with the last fifty: what has changed and what has stayed the same?",
    ],
  },
  items: {
    tr: [
      "En iyi ve en kötü beş kaydı yan yana koy; aralarındaki farkı ne açıklıyor?",
      "Kayıtları iyi, orta ve zayıf olarak üç gruba ayır; sınırları ve grup büyüklüklerini yaz.",
      "Sütunları tek puanda birleştiren bir ölçüt öner, formülünü yaz ve ilk on kaydı sırala.",
      "Sonucu en çok hangi sütun belirliyor? Tablodan iki örnekle göster.",
      "Koşulları iyi olduğu hâlde zayıf kalan ya da tersi olan kayıtları bul ve yorumla.",
      "Kaynağın yalnız on kayda yetse hangilerine harcardın? Sıralayıp gerekçesini yaz.",
      "Tipik bir kayıt nasıl görünüyor? Her sütun için medyanı yaz ve uç değerlerle karşılaştır.",
      "İki sütunun oranından yeni bir gösterge türet ve en dikkat çekici üç sonucu ver.",
    ],
    en: [
      "Put the five best and the five worst records side by side; what explains the difference?",
      "Sort the records into three groups, good, middling and weak; give the limits and the size of each group.",
      "Propose a measure that joins the columns into one score, write its formula and rank the first ten records.",
      "Which column decides the outcome most? Show it with two examples from the table.",
      "Find records that do poorly in good conditions, or the reverse, and comment on them.",
      "If you had resources for ten records only, which would you choose? Rank them and give your reasons.",
      "What does a typical record look like? Give the median of each column and compare it with the extremes.",
      "Derive a new indicator from the ratio of two columns and give its three most striking results.",
    ],
  },
  events: {
    tr: [
      "Kayıtlar en çok hangi grupta ya da zaman diliminde yoğunlaşıyor? Payını yüzdeyle yaz.",
      "Olumsuz sonuçlanan kayıtların ortak özellikleri neler? Olumlu olanlarla karşılaştır.",
      "En pahalıya gelen beş kaydı bul ve önlenebilir olup olmadıklarını tartış.",
      "Gruplara göre başarı ya da sorun oranını küçük bir tabloda ver.",
      "Bu kayıtlardan \"eğer … ise …\" biçiminde basit bir kural çıkar ve kaç satırda doğru çıktığını söyle.",
      "Tutarsız ya da şüpheli görünen üç kaydı incele ve olası sebeplerini yaz.",
      "Süre ya da tutarın dağılımını özetle: medyan, yüzde doksanlık dilim ve en uç değer.",
      "Bir haftalık iyileştirme planı yaz: önce neyi düzeltirdin, hangi sayıyla takip ederdin?",
    ],
    en: [
      "In which group or time of day do the records concentrate? Give its share as a percentage.",
      "What do the records that ended badly have in common? Compare them with those that ended well.",
      "Find the five most expensive records and discuss whether they could have been prevented.",
      "Give the success or problem rate of each group in a small table.",
      "Draw a simple rule of the form \"if … then …\" from these records and say in how many rows it holds.",
      "Look into three records that seem inconsistent or suspicious and write the likely reasons.",
      "Sum up how the duration or the amount is spread: the median, the ninetieth percentile and the extreme.",
      "Write an improvement plan for one week: what would you fix first, and which number would you follow?",
    ],
  },
  trial: {
    tr: [
      "Gruplar arasındaki en büyük farkı bul; bu fark rastlantıyla açıklanabilir mi?",
      "Sonucu bozabilecek karıştırıcı bir etken var mı? Veriden örnek ver.",
      "Bulguyu doğrulayacak bir sonraki deneyi tasarla: hangi değişken, kaç tekrar, hangi ölçüt?",
      "Hangi koşulda sonuçlar en tutarlı, hangisinde en dağınık? Yayılımı sayıyla karşılaştır.",
      "İki değişken birlikte değişince etkisi tek tek etkilerinin toplamından farklı mı? Göster.",
      "Bu deneyden pratikte kullanılacak tek bir ayar seçilse hangisi olurdu? Ne kadar kazandırır?",
    ],
    en: [
      "Find the largest difference between the groups; could chance explain it?",
      "Is there a confounding factor that could spoil the result? Give an example from the data.",
      "Design the next experiment to confirm the finding: which variable, how many repeats, which measure?",
      "Under which condition are the results most consistent and under which most scattered? Compare the spread in numbers.",
      "When two variables change together, does the effect differ from the sum of their separate effects? Show it.",
      "If one setting from this experiment were chosen for everyday use, which would it be? How much would it gain?",
    ],
  },
};

/**
 * The follow-up questions of a task, one per turn after the table's own: those for its kind of table mixed with the
 * general ones, in an order that changes with `seed`, so sessions do not repeat each other.
 */
export function followUpsFor(task, lang, seed) {
  const of = (lists) => lists?.[lang] ?? lists?.tr ?? [];
  const list = task.followUps ? [...of(task.followUps)] : [...of(KIND_FOLLOW_UPS[task.kind]), ...of(GENERAL_FOLLOW_UPS)];
  const r = seeded(seed);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** The first, small turn of a multi-turn session: it buys the channel and shows the miner answers. */
const WARM_UPS = {
  tr: [
    "Merhaba! Birazdan sana bir veri tablosu göndereceğim ve hakkında art arda birkaç soru soracağım. Hazırsan yalnızca \"hazırım\" yaz.",
    "Selam! Sana bir CSV veri seti ve ardından analiz soruları göndereceğim. Hazır olduğunda sadece \"hazırım\" diye cevap ver.",
    "Merhaba, birlikte bir veri analizi yapacağız: önce tablo, sonra kısa sorular. Başlamaya hazırsan \"hazırım\" yaz.",
    "İyi günler! Birazdan bir tablo ve onunla ilgili sorular geliyor. Hazır olduğunu tek kelimeyle belirt: \"hazırım\".",
  ],
  en: [
    "Hi! In a moment I will send you a data table and ask several questions about it in a row. If you are ready, just reply \"ready\".",
    "Hello! I will send you a CSV dataset and then some analysis questions. When you are ready, answer only \"ready\".",
    "Hi, we are going to analyse some data together: first the table, then short questions. If you are ready to start, write \"ready\".",
    "Good day! A table and questions about it are coming next. Tell me you are ready in one word: \"ready\".",
  ],
};

export function warmUpFor(lang, seed) {
  const list = WARM_UPS[lang] ?? WARM_UPS.tr;
  return list[(seed >>> 0) % list.length];
}
