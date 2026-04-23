// ============================================================
// kurio-app alerts.js
// 変化点検知：絶対値閾値 + ネルソン法則（簡易版 R1/R2/R3）
// ============================================================
(function(global){
  'use strict';

  // ---------- 統計ヘルパ ----------
  function mean(arr){
    if (!arr.length) return 0;
    return arr.reduce((s,v)=>s+v,0) / arr.length;
  }
  function stddev(arr){
    if (arr.length < 2) return 0;
    const m = mean(arr);
    const sq = arr.reduce((s,v)=>s + (v-m)*(v-m), 0);
    return Math.sqrt(sq / (arr.length - 1));
  }

  // ---------- 体重アラート ----------
  // weight_logs 配列（新しい順 or 古い順どちらでも、内部でソート）
  // 各要素: { measured_at: ISO, weight_kg: number }
  function evaluateWeight(logs, options = {}){
    const {
      baselineMin = 8,     // 管理限界を算出する最小点数
      absNoticePct = 0.05, // 中心線±5%で注意
      absWarnPct   = 0.10, // 中心線±10%で警告
      absDangerPct = 0.15  // 中心線±15%で危険
    } = options;

    const alerts = [];
    if (!logs || logs.length === 0) return { alerts, state: 'no_data' };

    // 古い順にソート
    const sorted = [...logs].sort((a,b) =>
      new Date(a.measured_at) - new Date(b.measured_at)
    );
    const values = sorted.map(l => Number(l.weight_kg));
    const latest = values[values.length - 1];
    const latestLog = sorted[sorted.length - 1];

    if (values.length < baselineMin) {
      return {
        alerts: [],
        state: 'baseline_learning',
        progress: `${values.length} / ${baselineMin}`,
        latest,
        message: `ベースライン学習中（あと${baselineMin - values.length}回の測定で管理図が有効になります）`
      };
    }

    // 管理限界計算（最新点以外でベースラインを作る、self-biasを避ける）
    const base = values.slice(0, -1);
    const cl = mean(base);
    const sd = stddev(base);

    // 絶対値ベースの判定
    const absDiffPct = (latest - cl) / cl;
    if (Math.abs(absDiffPct) >= absDangerPct) {
      alerts.push({
        level: 'danger',
        rule: 'ABS15',
        title: '体重が中心線から±15%超え',
        message: `現在 ${latest}kg / 中心 ${cl.toFixed(2)}kg（${(absDiffPct*100).toFixed(1)}%）。獣医さんに相談してください。`
      });
    } else if (Math.abs(absDiffPct) >= absWarnPct) {
      alerts.push({
        level: 'warn',
        rule: 'ABS10',
        title: '体重が中心線から±10%超え',
        message: `現在 ${latest}kg / 中心 ${cl.toFixed(2)}kg（${(absDiffPct*100).toFixed(1)}%）。経過観察を。`
      });
    } else if (Math.abs(absDiffPct) >= absNoticePct) {
      alerts.push({
        level: 'notice',
        rule: 'ABS5',
        title: '体重が中心線から±5%超え',
        message: `現在 ${latest}kg / 中心 ${cl.toFixed(2)}kg（${(absDiffPct*100).toFixed(1)}%）。`
      });
    }

    // ネルソン R1：±3σ 外れ（絶対値と別の統計的根拠）
    if (sd > 0 && Math.abs(latest - cl) > 3 * sd) {
      alerts.push({
        level: 'danger',
        rule: 'NELSON_R1',
        title: '3σを超える変動',
        message: `統計的に異常な変動です（${latest}kg、3σ=${(3*sd).toFixed(2)}kg）。`
      });
    }

    // ネルソン R2：9点連続で片側
    if (values.length >= 9) {
      const last9 = values.slice(-9);
      if (last9.every(v => v > cl)) {
        alerts.push({
          level: 'notice',
          rule: 'NELSON_R2_UP',
          title: '9週連続で平均より上',
          message: '体重が長期的に増加傾向です。食事量・運動量の見直しを。'
        });
      } else if (last9.every(v => v < cl)) {
        alerts.push({
          level: 'warn',
          rule: 'NELSON_R2_DOWN',
          title: '9週連続で平均より下',
          message: '体重が長期的に減少傾向です。要注意。'
        });
      }
    }

    // ネルソン R3：6点連続で増加 or 減少
    if (values.length >= 6) {
      const last6 = values.slice(-6);
      let allInc = true, allDec = true;
      for (let i = 1; i < last6.length; i++) {
        if (last6[i] <= last6[i-1]) allInc = false;
        if (last6[i] >= last6[i-1]) allDec = false;
      }
      if (allInc) alerts.push({
        level: 'warn', rule: 'NELSON_R3_UP',
        title: '6週連続で体重増加',
        message: '明確な増加トレンド。フードの見直しタイミング。'
      });
      if (allDec) alerts.push({
        level: 'warn', rule: 'NELSON_R3_DOWN',
        title: '6週連続で体重減少',
        message: '明確な減少トレンド。獣医相談を推奨。'
      });
    }

    return {
      alerts, state: 'active',
      cl, sd, latest, latestAt: latestLog.measured_at,
      ucl10: cl * (1 + absWarnPct),
      lcl10: cl * (1 - absWarnPct)
    };
  }

  // ---------- トイレ（尿）アラート ----------
  // 1日の💦タップ数を見る。0回はオス猫だと命に関わるので最優先。
  function evaluateUrine(toiletLogs, today = new Date()){
    if (!toiletLogs) toiletLogs = [];
    const alerts = [];
    const todayStart = new Date(today); todayStart.setHours(0,0,0,0);
    const todayEnd   = new Date(today); todayEnd.setHours(23,59,59,999);

    // 今日の尿回数
    const urineToday = toiletLogs.filter(l =>
      l.type === 'urine' &&
      new Date(l.logged_at) >= todayStart &&
      new Date(l.logged_at) <= todayEnd
    ).length;

    // 現在時刻が朝なら判定しない（丸一日待つ）
    const hour = today.getHours();
    if (urineToday === 0 && hour >= 20) {
      alerts.push({
        level: 'danger',
        rule: 'URINE_ZERO',
        title: '今日まだ💦の記録がありません',
        message: 'オス猫の尿閉は24時間以内に命に関わることがあります。行動を観察し、トイレに頻繁に通っているのに出ていない場合は至急獣医へ。'
      });
    }

    return { alerts, urineToday };
  }

  // ---------- トイレ（便）アラート ----------
  function evaluateFeces(toiletLogs, today = new Date()){
    if (!toiletLogs) toiletLogs = [];
    const alerts = [];
    // 過去2日間の便回数
    const twoDaysAgo = new Date(today); twoDaysAgo.setDate(today.getDate() - 2);
    const fecesCount = toiletLogs.filter(l =>
      l.type === 'feces' && new Date(l.logged_at) >= twoDaysAgo
    ).length;

    if (fecesCount === 0) {
      alerts.push({
        level: 'notice',
        rule: 'FECES_2DAY_ZERO',
        title: '💩が2日連続ゼロ',
        message: '便秘の可能性。水分摂取と食事量を確認しましょう。'
      });
    }

    return { alerts, fecesCount };
  }

  // ---------- 食事アラート ----------
  // meal_logs: { log_date, amount_g }
  function evaluateMeals(mealLogs, options = {}){
    const { baselineMin = 14 } = options;
    const alerts = [];
    if (!mealLogs || mealLogs.length === 0) return { alerts, state: 'no_data' };

    // 日付でソート（古い順）
    const sorted = [...mealLogs].sort((a,b) =>
      new Date(a.log_date) - new Date(b.log_date)
    );
    // 日別合計（複数タイプあれば合算）
    const dailyMap = {};
    sorted.forEach(l => {
      dailyMap[l.log_date] = (dailyMap[l.log_date] || 0) + Number(l.amount_g);
    });
    const days = Object.keys(dailyMap).sort();
    const values = days.map(d => dailyMap[d]);

    if (values.length < baselineMin) {
      return {
        alerts: [],
        state: 'baseline_learning',
        progress: `${values.length} / ${baselineMin}`,
        message: `食事量の学習中（あと${baselineMin - values.length}日）`
      };
    }

    const base = values.slice(0, -1);
    const cl = mean(base);
    const sd = stddev(base);

    // ネルソン R3：6日連続で減少（食欲減退、肝リピドーシスのリスク警戒）
    if (values.length >= 6) {
      const last6 = values.slice(-6);
      let allDec = true;
      for (let i = 1; i < last6.length; i++) {
        if (last6[i] >= last6[i-1]) { allDec = false; break; }
      }
      if (allDec) alerts.push({
        level: 'warn',
        rule: 'NELSON_R3_MEAL_DOWN',
        title: '6日連続で食事量減少',
        message: '猫の食欲不振は肝リピドーシスにつながる恐れ。1週間続けば要受診。'
      });
    }

    // 今日の値が2σ以上下振れ
    const latest = values[values.length - 1];
    if (sd > 0 && (cl - latest) > 2 * sd) {
      alerts.push({
        level: 'warn',
        rule: 'MEAL_2SIGMA_DOWN',
        title: '今日の食事量が大きく少ない',
        message: `平均 ${cl.toFixed(0)}g に対して今日は ${latest}g。体調を観察してください。`
      });
    }

    return { alerts, state: 'active', cl, sd, latest };
  }

  // ---------- 総合評価 ----------
  function evaluateAll(data){
    const results = {
      weight: evaluateWeight(data.weight_logs || []),
      urine:  evaluateUrine(data.toilet_logs || []),
      feces:  evaluateFeces(data.toilet_logs || []),
      meals:  evaluateMeals(data.meal_logs || [])
    };
    const allAlerts = [
      ...(results.weight.alerts || []),
      ...(results.urine.alerts  || []),
      ...(results.feces.alerts  || []),
      ...(results.meals.alerts  || [])
    ];
    // 重大度順（danger→warn→notice）
    const order = { danger: 0, warn: 1, notice: 2 };
    allAlerts.sort((a,b) => order[a.level] - order[b.level]);
    return { results, allAlerts };
  }

  global.KurioAlerts = {
    mean, stddev,
    evaluateWeight, evaluateUrine, evaluateFeces, evaluateMeals, evaluateAll
  };
})(window);
