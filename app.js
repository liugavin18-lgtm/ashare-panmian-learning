/* =====================================================================
   A股看盘实战学院 — 原生交互与可视化引擎 (Zero-Framework Vanilla JS)
   涵盖：
   1. 状态持久化 (localStorage: ashare-panmian-progress-v1) & 主题切换
   2. 语音讲解引擎 (Audio + Web Speech API 自动无缝兜底)
   3. 第①段：五大维度卡片 & SVG 互动解剖图 (分时图 / 单根K线)
   4. 第②段：分时+五档+逐笔三屏联动动画实验室 & 六大量价K线解码器
   5. 第③段：大盘黄白线格局与情绪温度模拟器
   6. 第④段：四大经典案例 K线+分时逐帧动画剧场
   7. 第⑤段：8道带图实战看盘测验 & 第⑥段：每日SOP清单
   ===================================================================== */

(function () {
  "use strict";

  const STORAGE_KEY = "ashare-panmian-progress-v1";

  // 统一动画/定时器句柄池，防连点叠加
  const timers = {
    intraday: null,
    caseAnim: null,
    audioTick: null,
    stageRaf: null
  };

  // 默认持久化状态
  const defaultState = {
    theme: "dark",
    voice: "male",
    voiceRate: 1.0,
    visitedStages: [1],
    masteredStages: [],
    completedLabs: [],
    bestQuizScore: null,
    sopChecks: [false, false, false, false, false, false]
  };

  let appState = loadState();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(defaultState));
      const parsed = JSON.parse(raw);
      return {
        theme: parsed.theme === "light" ? "light" : "dark",
        voice: parsed.voice === "female" ? "female" : "male",
        voiceRate: [0.85, 1.0, 1.25, 1.5].includes(parsed.voiceRate) ? parsed.voiceRate : 1.0,
        visitedStages: Array.isArray(parsed.visitedStages) ? parsed.visitedStages : [1],
        masteredStages: Array.isArray(parsed.masteredStages) ? parsed.masteredStages : [],
        completedLabs: Array.isArray(parsed.completedLabs) ? parsed.completedLabs : [],
        bestQuizScore: typeof parsed.bestQuizScore === "number" ? parsed.bestQuizScore : null,
        sopChecks: Array.isArray(parsed.sopChecks) && parsed.sopChecks.length === 6
          ? parsed.sopChecks
          : [false, false, false, false, false, false]
      };
    } catch (_) {
      return JSON.parse(JSON.stringify(defaultState));
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (_) {
      // 忽略隐私模式下 localStorage 限制
    }
    updateProgressUI();
  }

  function markLabDone(labId) {
    if (!appState.completedLabs.includes(labId)) {
      appState.completedLabs.push(labId);
      saveState();
    }
  }

  function markStageVisited(stageNum) {
    if (!appState.visitedStages.includes(stageNum)) {
      appState.visitedStages.push(stageNum);
      saveState();
    }
  }

  // 获取当前主题颜色（供 Canvas 动态适配深浅色）
  function getThemeColors() {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    return {
      isLight,
      bg: isLight ? "#ffffff" : "#0b1324",
      grid: isLight ? "rgba(15,23,42,0.08)" : "rgba(148,163,184,0.12)",
      axisText: isLight ? "#64748b" : "#94a3b8",
      priceLine: isLight ? "#0f172a" : "#f8fafc",
      priceFill: isLight ? "rgba(2,132,199,0.12)" : "rgba(56,189,248,0.15)",
      avgLine: isLight ? "#d97706" : "#f59e0b",
      up: isLight ? "#dc2626" : "#ef4444",
      down: isLight ? "#059669" : "#10b981",
      accent: isLight ? "#0284c7" : "#38bdf8",
      zeroLine: isLight ? "rgba(100,116,139,0.5)" : "rgba(148,163,184,0.45)",
      labelBg: isLight ? "rgba(15,23,42,0.88)" : "rgba(15,23,42,0.92)"
    };
  }

  // Retina Canvas 适配工具
  function setupCanvas(canvas, cssHeight) {
    const parent = canvas.parentElement;
    const width = Math.max(280, Math.floor((parent ? parent.clientWidth : canvas.clientWidth) || 600));
    const height = cssHeight || parseInt(canvas.getAttribute("height"), 10) || 260;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width, height };
  }

  // 兼容所有浏览器的圆角矩形路径
  function drawRoundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  /* =====================================================================
     1. 导航、进度条与黑白两色底版切换
     ===================================================================== */
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    document.querySelectorAll("#themeSwitch .theme-opt").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.themeVal === theme);
    });
    // 重绘所有 Canvas 和 SVG 解剖图以适配黑底 / 白底
    redrawAllCanvases();
    if (document.getElementById("anatomySvgStage")) {
      renderAnatomy();
    }
  }

  function updateProgressUI() {
    // 7章浏览(40%) + 7章重点掌握(25%) + 4项互动(20%) + 测验完成(15%)
    const stageScore = Math.min(7, appState.visitedStages.length) / 7 * 40;
    const masterScore = Math.min(7, appState.masteredStages.length) / 7 * 25;
    const labScore = Math.min(4, appState.completedLabs.length) / 4 * 20;
    const quizScore = appState.bestQuizScore !== null ? 15 : 0;
    const pct = Math.round(stageScore + masterScore + labScore + quizScore);

    const pctEl = document.getElementById("progressPct");
    const fillEl = document.getElementById("progressMiniFill");
    if (pctEl) pctEl.textContent = pct + "%";
    if (fillEl) fillEl.style.width = pct + "%";

    const mCountEl = document.getElementById("masteryCountDisplay");
    if (mCountEl) mCountEl.textContent = `${appState.masteredStages.length} / 7 章`;

    document.querySelectorAll("#navLinks a").forEach((a) => {
      const s = Number(a.dataset.stage);
      a.classList.toggle("visited", appState.visitedStages.includes(s) || appState.masteredStages.includes(s));
    });

    document.querySelectorAll("[data-master-stage]").forEach((btn) => {
      const s = Number(btn.dataset.masterStage);
      const done = appState.masteredStages.includes(s);
      btn.classList.toggle("done", done);
      btn.textContent = done ? "✅ 本章重点已掌握" : "☐ 标记本章重点已掌握";
    });

    const bestEl = document.getElementById("bestScoreDisplay");
    if (bestEl) {
      bestEl.textContent = appState.bestQuizScore !== null ? appState.bestQuizScore + " 分" : "未测验";
    }
  }

  function initNavigationAndTheme() {
    applyTheme(appState.theme);
    updateProgressUI();

    document.querySelectorAll("#themeSwitch .theme-opt").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextTheme = btn.dataset.themeVal === "light" ? "light" : "dark";
        if (appState.theme === nextTheme) return;
        appState.theme = nextTheme;
        saveState();
        applyTheme(appState.theme);
      });
    });

    const mobileBtn = document.getElementById("mobileMenuBtn");
    const navLinks = document.getElementById("navLinks");
    if (mobileBtn && navLinks) {
      mobileBtn.addEventListener("click", () => navLinks.classList.toggle("open"));
      navLinks.querySelectorAll("a").forEach((a) => {
        a.addEventListener("click", () => navLinks.classList.remove("open"));
      });
    }

    // 滚动监听：更新顶部阅读进度条与当前激活阶段
    const sections = Array.from(document.querySelectorAll("[data-track-stage]"));
    const scrollBar = document.getElementById("topScrollBar");

    function onScroll() {
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = docHeight > 0 ? Math.min(1, Math.max(0, window.scrollY / docHeight)) : 0;
      if (scrollBar) scrollBar.style.width = (ratio * 100).toFixed(1) + "%";

      let currentStage = 1;
      for (const sec of sections) {
        const rect = sec.getBoundingClientRect();
        if (rect.top <= 160) {
          currentStage = Number(sec.dataset.trackStage);
        }
      }
      markStageVisited(currentStage);
      document.querySelectorAll("#navLinks a").forEach((a) => {
        a.classList.toggle("active", Number(a.dataset.stage) === currentStage);
      });
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* =====================================================================
     2. 语音导览引擎 + 17 幕音画同步互动演示舞台（Synced Visual Storyboard）
     ===================================================================== */
  let activeAudioGuide = null;
  let activeHtmlAudio = null;
  let audioSessionId = 0; // 递增会话令牌，彻底杜绝旧音频回调误触发叠音
  const sharedAudio = new Audio(); // 全局唯一音频单例，从根源杜绝双音重叠
  sharedAudio.preload = "auto";
  let audioElapsed = 0;
  let audioDuration = 45;
  const VOICE_RATES = [1.0, 1.25, 1.5, 0.85];

  // 每条语音的同步分镜剧本（按 0.0~1.0 相对时间比例映射，完美适配男/女声及任意倍速）
  const audioStoryboards = {
    intro: [
      {
        startRatio: 0.00, timeLbl: "00:00", scene: "fiveFunnel",
        title: "五维看盘决策漏斗",
        sub: "大盘 → 情绪 → 板块 → 量价 → 分时",
        caption: "看盘不是猜红绿涨跌，而是通过大盘、情绪、板块、量价、分时五层漏斗层层过滤出高胜率机会。"
      },
      {
        startRatio: 0.28, timeLbl: "00:08", scene: "topDownFlow",
        title: "自上而下核心口诀",
        sub: "定仓位 → 选主线 → 找买点",
        caption: "牢记职业口诀：先看大盘定仓位，再看板块选主线，最后才看个股分时图找精准买点。"
      },
      {
        startRatio: 0.56, timeLbl: "00:17", scene: "aShareRules",
        title: "A股三大核心交易制度",
        sub: "红涨绿跌 · T+1 · 10%/20%/30%涨跌停",
        caption: "先吃透底层规则：红涨绿跌、股票 T+1（当日买次日卖），以及主板 10%、创/科 20%、北交所 30% 涨跌停限制。"
      },
      {
        startRatio: 0.80, timeLbl: "00:24", scene: "noiseVsFrame",
        title: "全局框架 vs 情绪噪点",
        sub: "告别盯分时焦虑，建立稳定交易视角",
        caption: "先建立全局坐标框架，才能屏蔽盘中无意义的红绿波动噪音，不被主力情绪化洗盘甩下车。"
      }
    ],
    principle: [
      {
        startRatio: 0.00, timeLbl: "00:00", scene: "aucFake",
        title: "9:15-9:20 集合竞价演戏",
        sub: "可撤单区间：虚挂涨停试盘与撤单跳水",
        caption: "盘前 9:15-9:20 允许撤单，主力常挂涨停假单诱多吸睛，9:19:55 突然撤单让匹配价原形毕露。"
      },
      {
        startRatio: 0.20, timeLbl: "00:08", scene: "aucSnipe",
        title: "9:20 爆量比 & 9:24:50 抢筹",
        sub: "不可撤单区 + 红绿未匹配虚柱 + 尾秒偷袭",
        caption: "9:20 后进入不可撤单区，紧盯竞价爆量比（≥10%）、上方红色未匹配买单虚柱与 9:24:50 尾秒抢筹。"
      },
      {
        startRatio: 0.44, timeLbl: "00:18", scene: "intradayDuel",
        title: "分时白线 vs 均价黄线攻防",
        sub: "缩量回踩黄线买点 vs 跌破反抽无力逃生",
        caption: "均价黄线即当日全体买方平均成本：强势股回踩黄线缩量企稳；放量跌破且反抽不过即转弱逃生信号。"
      },
      {
        startRatio: 0.66, timeLbl: "00:27", scene: "tickCompare",
        title: "Level-2 逐笔“大单少笔”密码",
        sub: "980手/3笔(机构扫货) vs 980手/92笔(散户)",
        caption: "看右侧分时成交明细必须盯“笔数”：手数大但笔数极少是机构/大游资真扫货；笔数密密麻麻则是散户拥挤。"
      },
      {
        startRatio: 0.85, timeLbl: "00:35", scene: "volEstBar",
        title: "开盘 15 分钟预估全天量能",
        sub: "首 15 分 × 8.5 → 提前辨真放量还是缩量",
        caption: "利用早盘首 15 分钟成交额 ×8.5 经验倍率，9:45 即可预判全天是否温和放量或天量分歧。"
      }
    ],
    compare: [
      {
        startRatio: 0.00, timeLbl: "00:00", scene: "caseEastMoney",
        title: "东方财富 · 900.38亿史诗天量",
        sub: "2024.10.09 冲+19%滞涨收+2.22%逃生课",
        caption: "2024年10月9日东方财富创 900.38 亿破纪录天量（换手 25.92%），封板失败跌破黄线，是教科书级天量逃生课。"
      },
      {
        startRatio: 0.28, timeLbl: "00:10", scene: "caseHuaqiang",
        title: "深圳华强 · 17天16板(+377%)",
        sub: "2024.08-09 竞价弱转强与 9.9 跌停拐点",
        caption: "华为海思总龙头 17 天 16 板完整演绎分歧转一致弱转强，而在 9 月 6 日 41.55 元极值后，9 月 9 日直接开盘跌停拐点。"
      },
      {
        startRatio: 0.54, timeLbl: "00:19", scene: "caseInnolight",
        title: "中际旭创 · 800G 机构趋势中军",
        sub: "2023.03-06 沿 MA10/MA20 缩量回踩主升",
        caption: "2023 年 AI 算力光模块容量中军从 32 元起步数倍主升，典型“放量突破 → 缩量回踩 MA10 → 45°阶梯推进”。"
      },
      {
        startRatio: 0.77, timeLbl: "00:28", scene: "caseDazhong",
        title: "大众交通 · 33.22% 死亡换手",
        sub: "2024.07.31 52亿巨量换手与筑顶派发警钟",
        caption: "连涨 265% 至 10.20 元后，7 月 31 日换手飙至 33.22% 且散户席位霸榜，高位死亡换手敲响只卖不买警钟。"
      }
    ],
    sop: [
      {
        startRatio: 0.00, timeLbl: "00:00", scene: "sopMorning",
        title: "盘前梳理 & 9:20 竞价筛选",
        sub: "过滤隔夜消息 → 9:20 剔除假单锁主线",
        caption: "盘前梳理隔夜催化与连板梯队；9:20 后淘汰虚挂撤单，锁定板块集体红盘高开的真强势方向。"
      },
      {
        startRatio: 0.26, timeLbl: "00:09", scene: "sopGolden",
        title: "9:30-10:00 黄金半小时与午盘复盘",
        sub: "测全天成交额 + 盯炸板率与黄白线剪刀差",
        caption: "开盘半小时定全天量能与主线归属；午间重点复盘炸板率是否飙升、白黄线是否劈叉。"
      },
      {
        startRatio: 0.52, timeLbl: "00:18", scene: "sopTail",
        title: "尾盘真抢筹 vs 14:48 孤立偷袭",
        sub: "14:30 板块共振稳推 vs 14:48 无量直拉陷阱",
        caption: "尾盘辨别真伪：14:30 温和放量叠加板块抗跌可作先手观察；14:48 孤立直拉 80% 次日低开闷杀。"
      },
      {
        startRatio: 0.75, timeLbl: "00:26", scene: "sopRisk",
        title: "仓位风控铁律与合规第一课",
        sub: "单笔止损 ≤1.5% · 情绪仓位矩阵 · 审慎决策",
        caption: "严控仓位与止损永远是第一课：弱市降仓保本金，本站仅作金融科普教学，不构成投资建议。"
      }
    ],
    bond: [
      {
        startRatio: 0.00, timeLbl: "00:00", scene: "bondTypes",
        title: "中国国债全景品种地图",
        sub: "储蓄国债 · 记账式/ETF(T+0) · 1000元逆回购",
        caption: "中国国债涵盖银行保本的储蓄国债、证券账户 T+0 买卖的记账式国债/ETF，以及 1000 元起投的国债逆回购。"
      },
      {
        startRatio: 0.27, timeLbl: "00:16", scene: "bondSeesaw",
        title: "利率-价格跷跷板与久期放大",
        sub: "利率↓ 债价↑ · 30年长债 10bp 波动近 2%",
        caption: "国债价格与市场利率成反比：久期越长波动越剧烈，30 年期超长期国债利率每变动 10bp，价格反向波动近 2%！"
      },
      {
        startRatio: 0.54, timeLbl: "00:32", scene: "bondRepo",
        title: "国债逆回购：周四 1 天赚 3 天",
        sub: "14:30-14:55 卖出 204001/131810 · 次日可用买股",
        caption: "闲置资金每周四 14:30-15:00 卖出 1 天期逆回购，一次赚取周五+周末 3 天利息，次日 9:30 自动回账买股。"
      },
      {
        startRatio: 0.77, timeLbl: "00:46", scene: "bondCase",
        title: "24特国01 临停避坑 & 股债配置",
        sub: "2024.5.22 暴涨25%两次临停跳水 · 只看真实YTM",
        caption: "2024年5月22日 24特国01 首日暴涨 25% 触发两次临停后迅速回落；专业选手只看真实到期收益率与股债跷跷板节奏。"
      }
    ]
  };

  // 记录每条语音当前选中的分镜索引
  const stageSelectedChapter = { intro: 0, principle: 0, compare: 0, sop: 0, bond: 0 };
  let stageAnimPhase = 0;

  function drawAudioStoryboardScene(canvas, sceneName, phase) {
    if (!canvas) return;
    const { ctx, width, height } = setupCanvas(canvas, 220);
    const c = getThemeColors();
    const p = phase % 1; // 0..1 循环动画相位
    const ease = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, width, height);

    // 柔和背景网格
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    for (let x = 32; x < width; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
    }
    for (let y = 32; y < height; y += 40) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
    }

    const drawPillLabel = (x, y, txt, strokeCol, textCol) => {
      ctx.font = "bold 11px sans-serif";
      const tw = ctx.measureText(txt).width + 14;
      const bx = Math.min(width - tw - 6, Math.max(6, x - tw / 2));
      const by = Math.min(height - 22, Math.max(6, y));
      ctx.fillStyle = c.labelBg;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.2;
      drawRoundRect(ctx, bx, by, tw, 20, 6);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = textCol || "#f8fafc";
      ctx.textAlign = "left";
      ctx.fillText(txt, bx + 7, by + 13.5);
    };

    if (sceneName === "fiveFunnel") {
      const layers = [
        { name: "1. 大盘指数 & 全市场成交额", w: 0.86, col: c.accent },
        { name: "2. 市场情绪温度 & 炸板率", w: 0.72, col: "#22d3ee" },
        { name: "3. 主线板块梯队（龙头/中军）", w: 0.58, col: c.avgLine },
        { name: "4. K线趋势位置 & 成交量柱", w: 0.44, col: "#f97316" },
        { name: "5. 分时均价线 & 五档逐笔买点", w: 0.34, col: c.up }
      ];
      const activeIdx = Math.floor(p * 5) % 5;
      layers.forEach((ly, i) => {
        const bw = (width - 40) * ly.w;
        const bx = (width - bw) / 2;
        const by = 16 + i * 38;
        const isLit = i <= activeIdx;
        ctx.fillStyle = isLit ? (c.isLight ? "rgba(2,132,199,0.12)" : "rgba(56,189,248,0.16)") : (c.isLight ? "#f1f5f9" : "rgba(30,41,59,0.7)");
        ctx.strokeStyle = i === activeIdx ? ly.col : (isLit ? ly.col : c.grid);
        ctx.lineWidth = i === activeIdx ? 2.2 : 1.1;
        drawRoundRect(ctx, bx, by, bw, 30, 8);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = i === activeIdx ? ly.col : c.priceLine;
        ctx.font = i === activeIdx ? "bold 12px sans-serif" : "11.5px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(ly.name, width / 2, by + 19);
      });
    } else if (sceneName === "topDownFlow") {
      const nodes = [
        { x: width * 0.19, title: "① 看大盘", sub: "定仓位 (0~7成)", col: c.accent },
        { x: width * 0.50, title: "② 看板块", sub: "选最强主线梯队", col: c.avgLine },
        { x: width * 0.81, title: "③ 看分时", sub: "找低吸/突破买点", col: c.up }
      ];
      // 连线与流动光球
      ctx.strokeStyle = c.borderStrong || c.accent;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(nodes[0].x, 96); ctx.lineTo(nodes[2].x, 96); ctx.stroke();
      const pulseX = nodes[0].x + (nodes[2].x - nodes[0].x) * p;
      ctx.fillStyle = c.accent;
      ctx.beginPath(); ctx.arc(pulseX, 96, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(56,189,248,0.28)";
      ctx.beginPath(); ctx.arc(pulseX, 96, 15, 0, Math.PI * 2); ctx.fill();

      nodes.forEach((n, idx) => {
        const bw = Math.min(138, width * 0.27);
        const bx = n.x - bw / 2, by = 54;
        const active = Math.abs(pulseX - n.x) < 60;
        ctx.fillStyle = c.isLight ? "#ffffff" : "#131e33";
        ctx.strokeStyle = active ? n.col : c.grid;
        ctx.lineWidth = active ? 2.5 : 1.4;
        drawRoundRect(ctx, bx, by, bw, 84, 12);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = n.col;
        ctx.font = "bold 14px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(n.title, n.x, by + 34);
        ctx.fillStyle = c.axisText;
        ctx.font = "11px sans-serif";
        ctx.fillText(n.sub, n.x, by + 60);
      });
      drawPillLabel(width / 2, 166, "切忌顺序倒置：先看大盘再看个股，胜率翻倍", c.accent);
    } else if (sceneName === "aShareRules") {
      const colW = (width - 44) / 3;
      // 栏1: 红涨绿跌
      const x1 = 14;
      ctx.strokeStyle = c.grid; drawRoundRect(ctx, x1, 18, colW, 184, 10); ctx.stroke();
      ctx.fillStyle = c.priceLine; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("① 红涨绿跌", x1 + colW / 2, 40);
      const lift = Math.sin(p * Math.PI * 2) * 8;
      ctx.fillStyle = c.up; ctx.fillRect(x1 + colW * 0.26, 76 - lift, 22, 64 + lift);
      ctx.fillStyle = c.down; ctx.fillRect(x1 + colW * 0.58, 96 + lift, 22, 54 - lift);
      ctx.fillStyle = c.up; ctx.font = "bold 11px sans-serif"; ctx.fillText("阳线涨", x1 + colW * 0.26 + 11, 166);
      ctx.fillStyle = c.down; ctx.fillText("阴线跌", x1 + colW * 0.58 + 11, 166);

      // 栏2: T+1
      const x2 = 22 + colW;
      ctx.strokeStyle = c.grid; drawRoundRect(ctx, x2, 18, colW, 184, 10); ctx.stroke();
      ctx.fillStyle = c.priceLine; ctx.font = "bold 12px sans-serif";
      ctx.fillText("② 股票 T+1 制度", x2 + colW / 2, 40);
      ctx.fillStyle = c.up; drawRoundRect(ctx, x2 + 16, 62, colW - 32, 34, 7); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = "bold 11.5px sans-serif"; ctx.fillText("T 日：买入成交", x2 + colW / 2, 83);
      ctx.fillStyle = c.avgLine; ctx.font = "bold 11px sans-serif"; ctx.fillText("🔒 当日不可卖出", x2 + colW / 2, 118);
      ctx.fillStyle = c.accent; drawRoundRect(ctx, x2 + 16, 134, colW - 32, 34, 7); ctx.fill();
      ctx.fillStyle = "#031525"; ctx.font = "bold 11.5px sans-serif"; ctx.fillText("T+1 日：次日可卖", x2 + colW / 2, 155);

      // 栏3: 涨跌停幅度
      const x3 = 30 + colW * 2;
      ctx.strokeStyle = c.grid; drawRoundRect(ctx, x3, 18, colW, 184, 10); ctx.stroke();
      ctx.fillStyle = c.priceLine; ctx.font = "bold 12px sans-serif";
      ctx.fillText("③ 涨跌停板限制", x3 + colW / 2, 40);
      const bars = [
        { lbl: "主板", pct: "10%", h: 38, col: c.accent },
        { lbl: "创/科", pct: "20%", h: 72, col: c.avgLine },
        { lbl: "北交", pct: "30%", h: 102, col: c.up }
      ];
      bars.forEach((b, i) => {
        const bx = x3 + 14 + i * ((colW - 28) / 3);
        const bw = Math.max(18, (colW - 44) / 3);
        const bh = b.h * ease(p * 1.6);
        ctx.fillStyle = b.col;
        ctx.fillRect(bx, 166 - bh, bw, bh);
        ctx.fillStyle = c.axisText; ctx.font = "10px sans-serif";
        ctx.fillText(b.lbl, bx + bw / 2, 182);
        ctx.fillStyle = b.col; ctx.font = "bold 10px monospace";
        ctx.fillText(b.pct, bx + bw / 2, 160 - bh);
      });
    } else if (sceneName === "noiseVsFrame") {
      const half = width / 2;
      // 左侧散户噪点
      ctx.strokeStyle = c.down; ctx.lineWidth = 1.2;
      drawRoundRect(ctx, 14, 16, half - 22, 188, 10); ctx.stroke();
      ctx.fillStyle = c.down; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("❌ 盲目盯 1 分钟噪音（追涨杀跌）", 14 + (half - 22) / 2, 36);
      ctx.beginPath();
      for (let i = 0; i <= 26; i++) {
        const x = 24 + (i / 26) * (half - 42);
        const y = 115 + Math.sin(i * 1.9 + p * 8) * 34 + Math.cos(i * 3.1) * 14;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = c.down; ctx.lineWidth = 2; ctx.stroke();

      // 右侧职业趋势通道
      ctx.strokeStyle = c.accent; ctx.lineWidth = 1.2;
      drawRoundRect(ctx, half + 8, 16, half - 22, 188, 10); ctx.stroke();
      ctx.fillStyle = c.accent; ctx.font = "bold 12px sans-serif";
      ctx.fillText("✅ 职业五维框架（清晰支撑与风控）", half + 8 + (half - 22) / 2, 36);
      ctx.fillStyle = "rgba(56,189,248,0.12)";
      ctx.beginPath();
      ctx.moveTo(half + 20, 145); ctx.lineTo(width - 24, 65);
      ctx.lineTo(width - 24, 105); ctx.lineTo(half + 20, 178);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      const prog = Math.max(4, Math.floor(p * 18));
      for (let i = 0; i <= prog; i++) {
        const t = i / 18;
        const x = half + 20 + t * (half - 44);
        const y = 160 - t * 80 + Math.sin(t * 10) * 9;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = c.up; ctx.lineWidth = 2.6; ctx.stroke();
      drawPillLabel(half + (half - 6) / 2, 176, "趋势通道内拿得住，跌破底线果断走", c.accent);
    } else if (sceneName === "aucFake" || sceneName === "aucSnipe") {
      const padL = 36, padR = 20, padT = 22, plotW = width - padL - padR;
      const splitX = padL + plotW * 0.48;
      ctx.fillStyle = "rgba(245,158,11,0.09)"; ctx.fillRect(padL, padT, splitX - padL, 126);
      ctx.fillStyle = "rgba(56,189,248,0.08)"; ctx.fillRect(splitX, padT, width - padR - splitX, 126);
      ctx.strokeStyle = c.avgLine; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(splitX, padT); ctx.lineTo(splitX, 198); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = "bold 10.5px sans-serif"; ctx.textAlign = "left";
      ctx.fillStyle = c.avgLine; ctx.fillText("9:15-9:20 可撤单(演戏)", padL + 6, 36);
      ctx.fillStyle = c.accent; ctx.fillText("9:20-9:25 不可撤单(真资金)", splitX + 6, 36);

      const pts = sceneName === "aucFake"
        ? [[0, 118], [0.12, 48], [0.44, 48], [0.49, 132], [0.7, 126], [1, 122]]
        : [[0, 122], [0.22, 54], [0.46, 56], [0.50, 126], [0.68, 108], [0.86, 92], [0.94, 62], [1, 56]];
      const reveal = sceneName === "aucFake" ? Math.min(1, 0.15 + p * 0.95) : Math.min(1, 0.48 + p * 0.55);
      ctx.beginPath();
      let lastX = padL, lastY = 120;
      pts.forEach((pt, idx) => {
        if (pt[0] <= reveal) {
          const x = padL + pt[0] * plotW, y = pt[1];
          if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          lastX = x; lastY = y;
        }
      });
      ctx.strokeStyle = c.priceLine; ctx.lineWidth = 2.5; ctx.stroke();

      // 底部匹配柱 + 上方未匹配虚柱
      for (let i = 0; i < 14; i++) {
        const ratio = i / 13;
        if (ratio > reveal) break;
        const bx = padL + 8 + ratio * (plotW - 18);
        const bh = sceneName === "aucSnipe" && ratio > 0.5 ? 14 + (ratio - 0.5) * 68 : 16;
        ctx.fillStyle = ratio > 0.46 && ratio < 0.56 ? c.down : c.up;
        ctx.fillRect(bx, 198 - bh, 11, bh);
        if ((sceneName === "aucFake" && ratio < 0.46) || (sceneName === "aucSnipe" && ratio > 0.6)) {
          ctx.strokeStyle = c.up; ctx.setLineDash([2, 2]);
          ctx.strokeRect(bx, 198 - bh - 16, 11, 13); ctx.setLineDash([]);
        }
      }
      ctx.fillStyle = c.up; ctx.beginPath(); ctx.arc(lastX, lastY, 4.5, 0, Math.PI * 2); ctx.fill();
      if (sceneName === "aucFake") {
        drawPillLabel(splitX + 20, 72, "9:20 一到假涨停撤单跳水!", c.down);
      } else {
        drawPillLabel(width - 125, 42, "9:24:50 尾秒抢筹 · 爆量比≥12%", c.up);
      }
    } else if (sceneName === "intradayDuel") {
      const half = width / 2;
      // 左图：健康回踩黄线买点
      ctx.strokeStyle = c.upBorder || c.up; drawRoundRect(ctx, 12, 14, half - 18, 192, 10); ctx.stroke();
      ctx.fillStyle = c.up; ctx.font = "bold 11.5px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("✅ 回踩均价黄线缩量企稳（强势）", 12 + (half - 18) / 2, 34);
      const lx = (t) => 22 + t * (half - 38);
      const lWhite = [[0, 155], [0.22, 100], [0.45, 126], [0.7, 74], [1, 52]];
      const lYellow = [[0, 156], [0.3, 132], [0.6, 120], [1, 96]];
      const prog = Math.max(0.25, p);
      ctx.beginPath(); lYellow.forEach((pt, i) => (i ? ctx.lineTo(lx(pt[0]), pt[1]) : ctx.moveTo(lx(pt[0]), pt[1])));
      ctx.strokeStyle = c.avgLine; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); lWhite.forEach((pt, i) => { if (pt[0] <= prog + 0.1) i ? ctx.lineTo(lx(pt[0]), pt[1]) : ctx.moveTo(lx(pt[0]), pt[1]); });
      ctx.strokeStyle = c.priceLine; ctx.lineWidth = 2.4; ctx.stroke();
      drawPillLabel(lx(0.45), 144, "踩黄线不破 = 买点", c.up);

      // 右图：跌破均价黄线反抽无力
      ctx.strokeStyle = c.downBorder || c.down; drawRoundRect(ctx, half + 6, 14, half - 18, 192, 10); ctx.stroke();
      ctx.fillStyle = c.down; ctx.font = "bold 11.5px sans-serif";
      ctx.fillText("❌ 跌破黄线反抽不过（逃生预警）", half + 6 + (half - 18) / 2, 34);
      const rx = (t) => half + 16 + t * (half - 38);
      const rWhite = [[0, 110], [0.22, 62], [0.5, 132], [0.7, 114], [1, 174]];
      const rYellow = [[0, 112], [0.3, 98], [0.65, 108], [1, 130]];
      ctx.beginPath(); rYellow.forEach((pt, i) => (i ? ctx.lineTo(rx(pt[0]), pt[1]) : ctx.moveTo(rx(pt[0]), pt[1])));
      ctx.strokeStyle = c.avgLine; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); rWhite.forEach((pt, i) => { if (pt[0] <= prog + 0.1) i ? ctx.lineTo(rx(pt[0]), pt[1]) : ctx.moveTo(rx(pt[0]), pt[1]); });
      ctx.strokeStyle = c.priceLine; ctx.lineWidth = 2.4; ctx.stroke();
      drawPillLabel(rx(0.68), 144, "反抽不过黄线 = 离场", c.down);
    } else if (sceneName === "tickCompare") {
      const half = width / 2;
      // 左：980手 / 3笔 机构扫货
      ctx.strokeStyle = c.up; drawRoundRect(ctx, 14, 16, half - 22, 188, 10); ctx.stroke();
      ctx.fillStyle = c.up; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("★ 980手 / 仅 3 笔（均笔 327手）", 14 + (half - 22) / 2, 38);
      const barW = (half - 64) * ease(p * 1.4);
      [62, 98, 134].forEach((y, i) => {
        ctx.fillStyle = c.up;
        drawRoundRect(ctx, 28, y, Math.max(20, barW * (1 - i * 0.12)), 24, 5); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.font = "bold 10.5px monospace"; ctx.textAlign = "left";
        ctx.fillText(`主买大单 #${i + 1} · 320+手 B★`, 36, y + 16);
      });
      drawPillLabel(14 + (half - 22) / 2, 174, "机构/大游资真扫货穿档", c.up);

      // 右：980手 / 92笔 散户拥挤
      ctx.strokeStyle = c.avgLine; drawRoundRect(ctx, half + 8, 16, half - 22, 188, 10); ctx.stroke();
      ctx.fillStyle = c.avgLine; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("⚠️ 980手 / 92 笔（均笔仅 11手）", half + 8 + (half - 22) / 2, 38);
      const dotsCount = Math.floor(24 + p * 36);
      for (let i = 0; i < dotsCount; i++) {
        const col = i % 10, row = Math.floor(i / 10);
        const dx = half + 24 + col * ((half - 54) / 10);
        const dy = 58 + row * 17;
        ctx.fillStyle = i % 3 === 0 ? c.down : c.avgLine;
        ctx.fillRect(dx, dy, 10, 10);
      }
      drawPillLabel(half + 8 + (half - 22) / 2, 174, "散户碎单拥挤 / 量化拆单", c.avgLine);
    } else if (sceneName === "volEstBar") {
      ctx.fillStyle = c.priceLine; ctx.font = "bold 12.5px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("早盘 9:45 成交额预估全天公式：首 15 分钟 × 8.5", width / 2, 26);
      const baseY = 184;
      // 柱1 昨日20亿
      ctx.fillStyle = c.axisText; ctx.fillRect(width * 0.16, baseY - 82, 56, 82);
      ctx.fillStyle = c.priceLine; ctx.font = "bold 11px monospace"; ctx.fillText("昨日全天", width * 0.16 + 28, 202);
      ctx.fillText("20.0亿", width * 0.16 + 28, baseY - 88);
      // 柱2 首15分钟 4亿
      ctx.fillStyle = c.accent; ctx.fillRect(width * 0.44, baseY - 28, 56, 28);
      ctx.fillStyle = c.accent; ctx.fillText("9:45已成交", width * 0.44 + 28, 202);
      ctx.fillText("4.0亿", width * 0.44 + 28, baseY - 34);
      // 柱3 动态推算 34亿
      const growH = 28 + 110 * ease(p * 1.4);
      ctx.fillStyle = c.up; ctx.fillRect(width * 0.72, baseY - growH, 56, growH);
      ctx.fillStyle = c.up; ctx.fillText("预估全天", width * 0.72 + 28, 202);
      ctx.fillText("≈34.0亿 (1.7x)", width * 0.72 + 28, baseY - growH - 8);
      drawPillLabel(width * 0.59, 64, "× 8.5 倍率 → 温和增量放量", c.up);
    } else if (sceneName === "caseEastMoney") {
      // 东方财富 900.38亿天量长上影动态复盘
      const padL = 36, padR = 20, w = width - padL - padR;
      ctx.fillStyle = c.avgLine; ctx.font = "bold 11.5px sans-serif"; ctx.textAlign = "left";
      ctx.fillText("东方财富(300059) · 2024.10.09 破17年纪录 900.38亿元", padL, 20);
      const pts = [[0, 92], [0.16, 42], [0.32, 68], [0.5, 96], [0.68, 86], [0.85, 112], [1, 118]];
      const avg = [[0, 92], [0.2, 68], [0.5, 78], [0.8, 92], [1, 102]];
      const prog = Math.max(0.2, p);
      ctx.beginPath(); avg.forEach((pt, i) => (i ? ctx.lineTo(padL + pt[0] * w, pt[1]) : ctx.moveTo(padL + pt[0] * w, pt[1])));
      ctx.strokeStyle = c.avgLine; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); pts.forEach((pt, i) => { if (pt[0] <= prog + 0.12) i ? ctx.lineTo(padL + pt[0] * w, pt[1]) : ctx.moveTo(padL + pt[0] * w, pt[1]); });
      ctx.strokeStyle = c.priceLine; ctx.lineWidth = 2.5; ctx.stroke();
      // 底部 900亿柱冲破 699.9亿中国石油纪录线
      ctx.strokeStyle = c.up; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(padL, 166); ctx.lineTo(width - padR, 166); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = c.up; ctx.font = "10px monospace"; ctx.fillText("原纪录 699.9亿(2007中石油)", padL + 4, 162);
      const vH = 66 * ease(p * 1.5);
      ctx.fillStyle = c.up; ctx.fillRect(width - padR - 68, 206 - vH, 48, vH);
      ctx.fillStyle = "#fff"; ctx.font = "bold 10px monospace"; ctx.textAlign = "center";
      ctx.fillText("900.4亿", width - padR - 44, 202 - Math.min(vH - 12, 16));
      drawPillLabel(padL + w * 0.22, 30, "冲+19%封板失败", c.avgLine);
      drawPillLabel(padL + w * 0.56, 102, "破黄线收+2.22%(逃生!)", c.down);
    } else if (sceneName === "caseHuaqiang") {
      // 深圳华强 17天16板阶梯跃升 + 9.9跌停拐点
      const padL = 28, w = width - 56;
      ctx.fillStyle = c.up; ctx.font = "bold 11.5px sans-serif"; ctx.textAlign = "left";
      ctx.fillText("深圳华强(000062) · 2024.08.15–09.09 · 17天16板(+377%)", padL, 20);
      const bars = [18, 26, 35, 46, 52, 68, 84, 104, 128, 152, 134];
      const showN = Math.max(3, Math.ceil(p * bars.length));
      bars.slice(0, showN).forEach((bh, i) => {
        const bx = padL + i * (w / bars.length);
        const bw = Math.max(12, w / bars.length - 8);
        const isLast = i === bars.length - 1;
        ctx.fillStyle = isLast ? c.down : (i === 4 ? c.avgLine : c.up);
        ctx.fillRect(bx, 198 - bh, bw, bh);
      });
      drawPillLabel(padL + w * 0.42, 112, "分歧→次日9:20弱转强", c.avgLine);
      if (showN >= bars.length) {
        drawPillLabel(width - 110, 44, "9.06见顶41.55→9.09跌停!", c.down);
      }
    } else if (sceneName === "caseInnolight") {
      // 中际旭创 32元起步沿MA10阶梯主升
      const padL = 28, w = width - 56;
      ctx.fillStyle = c.accent; ctx.font = "bold 11.5px sans-serif"; ctx.textAlign = "left";
      ctx.fillText("中际旭创(300308) · 2023.03–06 · 800G机构趋势中军", padL, 20);
      const pts = [[0, 178], [0.18, 138], [0.3, 152], [0.52, 102], [0.64, 118], [0.85, 64], [1, 44]];
      const ma = [[0, 184], [0.3, 156], [0.64, 122], [1, 74]];
      ctx.beginPath(); ma.forEach((pt, i) => (i ? ctx.lineTo(padL + pt[0] * w, pt[1]) : ctx.moveTo(padL + pt[0] * w, pt[1])));
      ctx.strokeStyle = c.avgLine; ctx.lineWidth = 2.2; ctx.setLineDash([5, 3]); ctx.stroke(); ctx.setLineDash([]);
      const prog = Math.max(0.25, p);
      ctx.beginPath(); pts.forEach((pt, i) => { if (pt[0] <= prog + 0.12) i ? ctx.lineTo(padL + pt[0] * w, pt[1]) : ctx.moveTo(padL + pt[0] * w, pt[1]); });
      ctx.strokeStyle = c.up; ctx.lineWidth = 2.8; ctx.stroke();
      drawPillLabel(padL + w * 0.30, 162, "① 缩量踩MA10", c.accent);
      drawPillLabel(padL + w * 0.64, 128, "② 缩量再踩MA10", c.accent);
      drawPillLabel(padL + w * 0.82, 34, "32元起步多倍趋势主升", c.up);
    } else if (sceneName === "caseDazhong") {
      // 大众交通 33.22% 死亡换手
      const padL = 28, w = width - 56;
      ctx.fillStyle = c.down; ctx.font = "bold 11.5px sans-serif"; ctx.textAlign = "left";
      ctx.fillText("大众交通(600611) · 2024.07.31 换手33.22% · 高位筑顶派发", padL, 20);
      const pts = [[0, 150], [0.25, 110], [0.5, 48], [0.65, 66], [0.82, 92], [1, 124]];
      const prog = Math.max(0.25, p);
      ctx.beginPath(); pts.forEach((pt, i) => { if (pt[0] <= prog + 0.12) i ? ctx.lineTo(padL + pt[0] * w, pt[1]) : ctx.moveTo(padL + pt[0] * w, pt[1]); });
      ctx.strokeStyle = c.priceLine; ctx.lineWidth = 2.5; ctx.stroke();
      // 换手柱（30%红线）
      ctx.strokeStyle = c.up; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(padL, 164); ctx.lineTo(width - 28, 164); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = c.up; ctx.font = "10px monospace"; ctx.fillText("30% 死亡换手红线", padL + 4, 160);
      [14, 24, 36, 56, 46, 40].forEach((vh, i) => {
        const bx = padL + (i / 5.4) * (w - 30);
        const hDraw = vh * ease(p * 1.4);
        ctx.fillStyle = vh >= 48 ? c.down : c.avgLine;
        ctx.fillRect(bx, 206 - hDraw, 22, hDraw);
      });
      drawPillLabel(padL + w * 0.56, 36, "摸高10.20元 · 换手33.22%筑顶!", c.down);
    } else if (sceneName === "sopMorning") {
      const steps = [
        { t: "08:45", txt: "梳理隔夜催化与外盘", col: c.accent },
        { t: "09:15", txt: "观察异动不轻信虚挂", col: c.avgLine },
        { t: "09:20", txt: "剔除撤单，留真抢筹", col: c.up },
        { t: "09:25", txt: "锁定主线高开核心池", col: c.up }
      ];
      const cur = Math.floor(p * 4) % 4;
      steps.forEach((st, i) => {
        const by = 18 + i * 48;
        ctx.fillStyle = i === cur ? (c.isLight ? "rgba(2,132,199,0.12)" : "rgba(56,189,248,0.16)") : (c.isLight ? "#f8fafc" : "#131e33");
        ctx.strokeStyle = i <= cur ? st.col : c.grid;
        ctx.lineWidth = i === cur ? 2.2 : 1.1;
        drawRoundRect(ctx, 24, by, width - 48, 38, 9); ctx.fill(); ctx.stroke();
        ctx.fillStyle = st.col; ctx.font = "bold 12px monospace"; ctx.textAlign = "left";
        ctx.fillText(st.t, 40, by + 23);
        ctx.fillStyle = c.priceLine; ctx.font = i === cur ? "bold 12.5px sans-serif" : "12px sans-serif";
        ctx.fillText(st.txt, 102, by + 23);
        ctx.fillStyle = i <= cur ? st.col : c.axisText; ctx.textAlign = "right";
        ctx.fillText(i <= cur ? "✓ 已执行" : "待进入", width - 38, by + 23);
      });
    } else if (sceneName === "sopGolden") {
      ctx.fillStyle = c.priceLine; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("全天 4 小时交易窗口：只抓关键节点，屏蔽垃圾时间", width / 2, 26);
      const trackY = 92, x0 = 36, x1 = width - 36;
      ctx.strokeStyle = c.grid; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(x0, trackY); ctx.lineTo(x1, trackY); ctx.stroke();
      const px = x0 + (x1 - x0) * p;
      ctx.strokeStyle = c.accent; ctx.beginPath(); ctx.moveTo(x0, trackY); ctx.lineTo(px, trackY); ctx.stroke();
      ctx.fillStyle = c.accent; ctx.beginPath(); ctx.arc(px, trackY, 8, 0, Math.PI * 2); ctx.fill();
      [
        { r: 0.0, t: "9:20竞价", d: "辨真伪" },
        { r: 0.28, t: "9:30-10:00", d: "测全天量能" },
        { r: 0.62, t: "11:30午盘", d: "查炸板/黄白线" },
        { r: 1.0, t: "14:30尾盘", d: "定先手/复盘" }
      ].forEach((nd) => {
        const nx = x0 + (x1 - x0) * nd.r;
        ctx.fillStyle = p >= nd.r ? c.up : c.axisText;
        ctx.beginPath(); ctx.arc(nx, trackY, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = c.priceLine; ctx.font = "bold 10.5px monospace"; ctx.textAlign = "center";
        ctx.fillText(nd.t, nx, trackY - 16);
        ctx.fillStyle = c.axisText; ctx.font = "10px sans-serif";
        ctx.fillText(nd.d, nx, trackY + 24);
      });
      drawPillLabel(width / 2, 162, "核心观察：炸板率 < 25% 且黄线不跳水才积极做多", c.accent);
    } else if (sceneName === "sopTail") {
      const half = width / 2;
      ctx.strokeStyle = c.up; drawRoundRect(ctx, 12, 16, half - 18, 188, 10); ctx.stroke();
      ctx.fillStyle = c.up; ctx.font = "bold 11.5px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("✅ 14:30 温和放量 + 板块共振", 12 + (half - 18) / 2, 36);
      const lx = (t) => 22 + t * (half - 38);
      ctx.beginPath();
      [[0, 130], [0.3, 124], [0.6, 114], [0.8, 92], [1, 68]].forEach((pt, i) => (i ? ctx.lineTo(lx(pt[0]), pt[1]) : ctx.moveTo(lx(pt[0]), pt[1])));
      ctx.strokeStyle = c.up; ctx.lineWidth = 2.5; ctx.stroke();
      drawPillLabel(12 + (half - 18) / 2, 164, "全天承接稳 · 可作次日先手", c.up);

      ctx.strokeStyle = c.down; drawRoundRect(ctx, half + 6, 16, half - 18, 188, 10); ctx.stroke();
      ctx.fillStyle = c.down; ctx.font = "bold 11.5px sans-serif";
      ctx.fillText("❌ 14:48 全天水下孤立直拉", half + 6 + (half - 18) / 2, 36);
      const rx = (t) => half + 16 + t * (half - 38);
      const tailJump = 148 - 88 * ease(Math.max(0, (p - 0.35) * 1.8));
      ctx.beginPath();
      [[0, 146], [0.4, 152], [0.82, 148], [0.92, tailJump], [1, tailJump - 8]].forEach((pt, i) => (i ? ctx.lineTo(rx(pt[0]), pt[1]) : ctx.moveTo(rx(pt[0]), pt[1])));
      ctx.strokeStyle = c.avgLine; ctx.lineWidth = 2.5; ctx.stroke();
      drawPillLabel(half + 6 + (half - 18) / 2, 164, "偷袭做图 · 次日极易低开闷杀", c.down);
    } else if (sceneName === "sopRisk") {
      ctx.fillStyle = c.priceLine; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("职业风控第一课：情绪仓位矩阵 & 单笔止损 ≤ 1.5%", width / 2, 24);
      const cols = [
        { lbl: "冰点 <30°", pos: "0~1成", h: 24, col: c.down },
        { lbl: "震荡 35-65°", pos: "3成仓", h: 68, col: c.accent },
        { lbl: "主升 >65°", pos: "5~7成", h: 118, col: c.up }
      ];
      cols.forEach((b, i) => {
        const bx = width * 0.14 + i * (width * 0.28);
        const bh = b.h * ease(p * 1.5);
        ctx.fillStyle = b.col;
        drawRoundRect(ctx, bx, 174 - bh, 64, bh, 6); ctx.fill();
        ctx.fillStyle = b.col; ctx.font = "bold 11.5px monospace"; ctx.textAlign = "center";
        ctx.fillText(b.pos, bx + 32, 166 - bh);
        ctx.fillStyle = c.axisText; ctx.font = "11px sans-serif";
        ctx.fillText(b.lbl, bx + 32, 194);
      });
      drawPillLabel(width * 0.5, 44, "🛡️ 铁律：买前先设止损 · 本站仅作金融科普教学", c.avgLine);
    } else if (sceneName === "bondTypes") {
      const items = [
        { t: "储蓄国债", s: "银行买 · 100元起 · 保本免税", col: c.down },
        { t: "记账式/国债ETF", s: "证券账户 T+0 · 吃息+利率波段", col: c.accent },
        { t: "国债逆回购", s: "204001/131810 · 1000元起卖出", col: c.up },
        { t: "国债期货 T/TL", s: "机构对冲 · 盯盘看股债跷跷板", col: c.avgLine }
      ];
      const cur = Math.floor(p * 4) % 4;
      items.forEach((it, i) => {
        const col = i % 2, row = Math.floor(i / 2);
        const bw = (width - 42) / 2, bh = 74;
        const bx = 14 + col * (bw + 14), by = 22 + row * (bh + 14);
        ctx.fillStyle = i === cur ? (c.isLight ? "rgba(2,132,199,0.11)" : "rgba(56,189,248,0.16)") : (c.isLight ? "#f8fafc" : "#131e33");
        ctx.strokeStyle = i === cur ? it.col : c.grid;
        ctx.lineWidth = i === cur ? 2.4 : 1.2;
        drawRoundRect(ctx, bx, by, bw, bh, 10); ctx.fill(); ctx.stroke();
        ctx.fillStyle = it.col; ctx.font = "bold 13px sans-serif"; ctx.textAlign = "left";
        ctx.fillText(it.t, bx + 12, by + 28);
        ctx.fillStyle = c.axisText; ctx.font = "11px sans-serif";
        ctx.fillText(it.s, bx + 12, by + 52);
      });
      drawPillLabel(width / 2, 192, "国家信用背书 · 免利息税 · 按期限与工具灵活配置", c.accent);
    } else if (sceneName === "bondSeesaw") {
      ctx.fillStyle = c.priceLine; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("债券定价核心铁律：市场利率 ↓ ⇔ 债券价格 ↑", width / 2, 24);
      const tilt = Math.sin(p * Math.PI * 2) * 26;
      const cx = width / 2, cy = 122, arm = Math.min(150, width * 0.34);
      // 支点三角
      ctx.fillStyle = c.accent;
      ctx.beginPath(); ctx.moveTo(cx, cy + 4); ctx.lineTo(cx - 16, cy + 36); ctx.lineTo(cx + 16, cy + 36); ctx.closePath(); ctx.fill();
      // 跷跷板横杆
      ctx.strokeStyle = c.priceLine; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(cx - arm, cy + tilt); ctx.lineTo(cx + arm, cy - tilt); ctx.stroke();
      // 左侧：利率
      ctx.fillStyle = tilt > 0 ? c.down : c.up;
      drawRoundRect(ctx, cx - arm - 44, cy + tilt - 34, 88, 30, 7); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = "bold 11.5px sans-serif";
      ctx.fillText(tilt > 0 ? "市场利率 ↓" : "市场利率 ↑", cx - arm, cy + tilt - 15);
      // 右侧：国债价格
      ctx.fillStyle = tilt > 0 ? c.up : c.down;
      drawRoundRect(ctx, cx + arm - 44, cy - tilt - 34, 88, 30, 7); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(tilt > 0 ? "国债价格 ↑" : "国债价格 ↓", cx + arm, cy - tilt - 15);
      drawPillLabel(cx, 178, "30年长债久期≈19年：利率变动10bp → 价格反向波动近2%", c.avgLine);
    } else if (sceneName === "bondRepo") {
      ctx.fillStyle = c.priceLine; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("国债逆回购黄金技巧：周四卖 1 天期 = 一次赚 3 天利息！", width / 2, 24);
      const days = [
        { d: "周四", tag: "14:45卖出", col: c.accent, earn: false },
        { d: "周五", tag: "计息第1天", col: c.up, earn: true },
        { d: "周六", tag: "计息第2天", col: c.up, earn: true },
        { d: "周日", tag: "计息第3天", col: c.up, earn: true },
        { d: "周一", tag: "本息可取", col: c.down, earn: false }
      ];
      const bw = Math.min(82, (width - 52) / 5);
      const gap = (width - 28 - bw * 5) / 4;
      const lit = Math.floor(p * 5) % 5;
      days.forEach((it, i) => {
        const bx = 14 + i * (bw + gap), by = 52;
        ctx.fillStyle = i <= lit ? (it.earn ? "rgba(239,68,68,0.16)" : "rgba(56,189,248,0.16)") : (c.isLight ? "#f8fafc" : "#131e33");
        ctx.strokeStyle = i <= lit ? it.col : c.grid;
        ctx.lineWidth = i === lit ? 2.4 : 1.2;
        drawRoundRect(ctx, bx, by, bw, 88, 10); ctx.fill(); ctx.stroke();
        ctx.fillStyle = it.col; ctx.font = "bold 13px sans-serif"; ctx.textAlign = "center";
        ctx.fillText(it.d, bx + bw / 2, by + 32);
        ctx.fillStyle = c.priceLine; ctx.font = "10.5px sans-serif";
        ctx.fillText(it.tag, bx + bw / 2, by + 62);
      });
      drawPillLabel(width / 2, 168, "周五 9:30 开盘资金自动可用买股，丝毫不耽误炒股！", c.up);
    } else if (sceneName === "bondCase") {
      const padL = 30, w = width - 60;
      ctx.fillStyle = c.up; ctx.font = "bold 11.5px sans-serif"; ctx.textAlign = "left";
      ctx.fillText("2024.05.22「24特国01(019742)」上市首日两度临停复盘", padL, 20);
      ctx.fillStyle = "rgba(148,163,184,0.16)";
      ctx.fillRect(padL + w * 0.14, 34, w * 0.16, 152);
      ctx.fillRect(padL + w * 0.42, 34, w * 0.44, 152);
      const pts = [[0, 168], [0.14, 108], [0.30, 108], [0.42, 46], [0.86, 46], [0.94, 156], [1, 162]];
      const prog = Math.max(0.22, p);
      ctx.beginPath();
      pts.forEach((pt, i) => { if (pt[0] <= prog + 0.15) i ? ctx.lineTo(padL + pt[0] * w, pt[1]) : ctx.moveTo(padL + pt[0] * w, pt[1]); });
      ctx.strokeStyle = c.up; ctx.lineWidth = 2.6; ctx.stroke();
      drawPillLabel(padL + w * 0.22, 114, "+13.1% 临停①", c.avgLine);
      drawPillLabel(padL + w * 0.58, 36, "124.999元(+25%) 临停至15:27", c.up);
      drawPillLabel(width - 110, 164, "尾盘断崖跳水!", c.down);
    }
  }

  function renderGuideStageUI(guide, chapterIdx) {
    const id = guide.dataset.audioId;
    const chapters = audioStoryboards[id];
    if (!chapters || !chapters.length) return;
    const safeIdx = Math.min(chapters.length - 1, Math.max(0, chapterIdx));
    stageSelectedChapter[id] = safeIdx;
    const ch = chapters[safeIdx];

    const stage = guide.querySelector(".audio-stage");
    if (!stage) return;
    const titleEl = stage.querySelector(".audio-stage-scene-title");
    const capEl = stage.querySelector(".audio-stage-caption");
    if (titleEl) titleEl.textContent = `🎬 分镜 ${safeIdx + 1} / ${chapters.length} · ${ch.title}`;
    if (capEl) capEl.textContent = ch.caption;

    stage.querySelectorAll(".audio-chapter-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.chIdx) === safeIdx);
    });

    const canvas = stage.querySelector(".audio-stage-canvas");
    if (canvas && stage.classList.contains("open")) {
      drawAudioStoryboardScene(canvas, ch.scene, stageAnimPhase);
    }
  }

  function syncAudioStageByRatio(guide, ratio) {
    const id = guide.dataset.audioId;
    const chapters = audioStoryboards[id];
    if (!chapters) return;
    let targetIdx = 0;
    for (let i = 0; i < chapters.length; i++) {
      if (ratio >= chapters[i].startRatio) targetIdx = i;
    }
    if (stageSelectedChapter[id] !== targetIdx) {
      renderGuideStageUI(guide, targetIdx);
    }
  }

  function setStageOpen(guide, isOpen) {
    const stage = guide.querySelector(".audio-stage");
    const btn = guide.querySelector(".audio-stage-toggle");
    if (!stage || !btn) return;
    stage.classList.toggle("open", isOpen);
    btn.classList.toggle("active", isOpen);
    btn.textContent = isOpen ? "🎬 收起同步图解" : "🎬 同步互动图解";
    if (isOpen) {
      renderGuideStageUI(guide, stageSelectedChapter[guide.dataset.audioId] || 0);
      startStageAnimLoop();
    }
  }

  let lastStageDrawTs = 0;
  function startStageAnimLoop() {
    if (timers.stageRaf) return;
    function tick(ts) {
      const openStages = Array.from(document.querySelectorAll(".audio-stage.open"));
      if (openStages.length === 0) {
        timers.stageRaf = null;
        return;
      }
      if (ts - lastStageDrawTs >= 42) { // ~24fps 丝滑低功耗
        lastStageDrawTs = ts;
        stageAnimPhase = (stageAnimPhase + 0.012) % 1;
        openStages.forEach((stage) => {
          const id = stage.dataset.stageFor;
          const chapters = audioStoryboards[id];
          if (!chapters) return;
          const ch = chapters[stageSelectedChapter[id] || 0];
          const canvas = stage.querySelector(".audio-stage-canvas");
          if (canvas && ch) {
            drawAudioStoryboardScene(canvas, ch.scene, stageAnimPhase);
          }
        });
      }
      timers.stageRaf = requestAnimationFrame(tick);
    }
    timers.stageRaf = requestAnimationFrame(tick);
  }

  function formatSec(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "00:00";
    const s = Math.floor(sec);
    const mm = String(Math.floor(s / 60)).padStart(2, "0");
    const ss = String(s % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  }

  function syncVoiceControlsUI() {
    document.querySelectorAll(".voice-opt").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.voice === appState.voice);
    });
    document.querySelectorAll(".voice-rate-btn").forEach((btn) => {
      btn.textContent = appState.voiceRate.toFixed(appState.voiceRate % 1 === 0 ? 1 : 2).replace(/0$/, "") + "x";
    });
  }

  function stopAllAudioGuides(resetBar) {
    audioSessionId++; // 立即作废一切历史异步回调与 Promise
    if (timers.audioTick) {
      clearInterval(timers.audioTick);
      timers.audioTick = null;
    }
    try {
      sharedAudio.onloadedmetadata = null;
      sharedAudio.ontimeupdate = null;
      sharedAudio.onended = null;
      sharedAudio.onerror = null;
      sharedAudio.pause();
    } catch (_) {}
    activeHtmlAudio = null;
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    if (activeAudioGuide) {
      const btn = activeAudioGuide.querySelector(".audio-play-btn");
      if (btn) btn.textContent = "▶";
      if (resetBar) {
        const fill = activeAudioGuide.querySelector(".audio-bar-fill");
        if (fill) fill.style.width = "0%";
      }
      activeAudioGuide = null;
    }
  }

  function startSpeechFallback(guide, totalSec, sessionId) {
    if (sessionId !== audioSessionId || activeAudioGuide !== guide) return;
    try { sharedAudio.pause(); } catch (_) {}
    activeHtmlAudio = null;

    const fill = guide.querySelector(".audio-bar-fill");
    const timeEl = guide.querySelector(".audio-time");
    const transcriptEl = guide.querySelector(".audio-transcript");
    const plainText = transcriptEl ? transcriptEl.textContent.trim() : "";

    audioElapsed = 0;
    audioDuration = totalSec;

    if ("speechSynthesis" in window && plainText) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(plainText);
        utter.lang = "zh-CN";
        utter.rate = appState.voiceRate;
        const voices = window.speechSynthesis.getVoices();
        const zhVoice = voices.find((v) => v.lang && v.lang.toLowerCase().includes("zh"));
        if (zhVoice) utter.voice = zhVoice;
        utter.onend = () => {
          if (sessionId === audioSessionId && activeAudioGuide === guide) {
            fill.style.width = "100%";
            timeEl.textContent = `${formatSec(totalSec)} / ${formatSec(totalSec)}`;
            stopAllAudioGuides(false);
          }
        };
        window.speechSynthesis.speak(utter);
      } catch (_) {
        if (transcriptEl) transcriptEl.classList.add("open");
      }
    } else if (transcriptEl) {
      transcriptEl.classList.add("open");
    }

    timers.audioTick = setInterval(() => {
      if (sessionId !== audioSessionId) {
        clearInterval(timers.audioTick);
        timers.audioTick = null;
        return;
      }
      audioElapsed += 0.25 * appState.voiceRate;
      const ratio = Math.min(1, audioElapsed / audioDuration);
      fill.style.width = (ratio * 100).toFixed(1) + "%";
      timeEl.textContent = `${formatSec(audioElapsed)} / ${formatSec(audioDuration)}`;
      syncAudioStageByRatio(guide, ratio);
      if (audioElapsed >= audioDuration) {
        stopAllAudioGuides(false);
      }
    }, 250);
  }

  function playGuide(guide, totalSec, seekRatio) {
    const id = guide.dataset.audioId;
    const playBtn = guide.querySelector(".audio-play-btn");
    const fill = guide.querySelector(".audio-bar-fill");
    const timeEl = guide.querySelector(".audio-time");

    stopAllAudioGuides(false);
    const mySession = audioSessionId;

    // 自动展开正在播放的同步互动图解舞台
    setStageOpen(guide, true);
    activeAudioGuide = guide;
    playBtn.textContent = "⏸";

    if (typeof seekRatio === "number") {
      syncAudioStageByRatio(guide, seekRatio);
    } else {
      syncAudioStageByRatio(guide, 0);
    }

    const src = `audio/${id}_${appState.voice}.mp3`;
    const audio = sharedAudio;
    activeHtmlAudio = audio;

    let fellBack = false;
    const triggerFallback = (err) => {
      // 被新的切换/暂停正常打断(AbortError)或会话已过期，绝不拉起系统语音兜底
      if (fellBack || mySession !== audioSessionId || activeHtmlAudio !== audio) return;
      if (err && (err.name === "AbortError" || err.name === "NotAllowedError")) return;
      fellBack = true;
      startSpeechFallback(guide, totalSec, mySession);
    };

    audio.onloadedmetadata = () => {
      if (mySession !== audioSessionId || activeHtmlAudio !== audio) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : totalSec;
      if (typeof seekRatio === "number" && seekRatio > 0 && seekRatio < 1) {
        audio.currentTime = dur * seekRatio;
      } else {
        audio.currentTime = 0;
      }
      audio.playbackRate = appState.voiceRate;
      timeEl.textContent = `${formatSec(audio.currentTime)} / ${formatSec(dur)}`;
    };

    audio.ontimeupdate = () => {
      if (mySession !== audioSessionId || activeHtmlAudio !== audio) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : totalSec;
      const ratio = Math.min(1, audio.currentTime / dur);
      fill.style.width = (ratio * 100).toFixed(1) + "%";
      timeEl.textContent = `${formatSec(audio.currentTime)} / ${formatSec(dur)}`;
      syncAudioStageByRatio(guide, ratio);
    };

    audio.onended = () => {
      if (mySession !== audioSessionId || activeHtmlAudio !== audio) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : totalSec;
      fill.style.width = "100%";
      timeEl.textContent = `${formatSec(dur)} / ${formatSec(dur)}`;
      stopAllAudioGuides(false);
    };

    audio.onerror = () => triggerFallback(null);

    audio.src = src;
    audio.playbackRate = appState.voiceRate;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch((err) => triggerFallback(err));
    }
  }

  function initAudioGuides() {
    const durations = { intro: 30, principle: 41, compare: 37, sop: 35, bond: 60 };
    syncVoiceControlsUI();

    document.querySelectorAll(".audio-guide").forEach((guide) => {
      const id = guide.dataset.audioId;
      const playBtn = guide.querySelector(".audio-play-btn");
      const bar = guide.querySelector(".audio-bar");
      const timeEl = guide.querySelector(".audio-time");
      const toggleBtn = guide.querySelector(".audio-script-toggle");
      const stageToggleBtn = guide.querySelector(".audio-stage-toggle");
      const transcriptEl = guide.querySelector(".audio-transcript");
      const chaptersBox = guide.querySelector(".audio-stage-chapters");
      const totalSec = durations[id] || 35;

      // 渲染该语音条的分镜导航卡片（点击可直接切图并跳播对应时段！）
      const chapters = audioStoryboards[id] || [];
      if (chaptersBox && chapters.length) {
        chaptersBox.innerHTML = chapters.map((ch, idx) => `
          <button class="audio-chapter-btn ${idx === 0 ? "active" : ""}" type="button" data-ch-idx="${idx}">
            <span class="audio-ch-time">${ch.timeLbl}</span>
            <span class="audio-ch-body">
              <strong>${ch.title}</strong>
              <span>${ch.sub}</span>
            </span>
          </button>`).join("") +
          `<div class="audio-stage-hint"><span>💡 点击任意分镜立即切换图解并跳播</span><span>音画实时联动</span></div>`;

        chaptersBox.querySelectorAll(".audio-chapter-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            const idx = Number(btn.dataset.chIdx);
            const ch = chapters[idx];
            if (!ch) return;
            stageAnimPhase = 0.02; // 从该分镜开头播放微动画
            renderGuideStageUI(guide, idx);
            if (activeAudioGuide === guide && activeHtmlAudio && Number.isFinite(activeHtmlAudio.duration) && activeHtmlAudio.duration > 1) {
              activeHtmlAudio.currentTime = activeHtmlAudio.duration * ch.startRatio;
              if (activeHtmlAudio.paused) {
                activeHtmlAudio.play().catch(() => {});
                if (playBtn) playBtn.textContent = "⏸";
              }
            } else {
              playGuide(guide, totalSec, ch.startRatio);
            }
          });
        });

        renderGuideStageUI(guide, 0);
      }

      if (stageToggleBtn) {
        stageToggleBtn.addEventListener("click", () => {
          const stage = guide.querySelector(".audio-stage");
          const nextOpen = stage ? !stage.classList.contains("open") : true;
          setStageOpen(guide, nextOpen);
        });
      }

      if (toggleBtn && transcriptEl) {
        toggleBtn.addEventListener("click", () => {
          const isOpen = transcriptEl.classList.toggle("open");
          toggleBtn.textContent = isOpen ? "收起文字稿" : "展开文字稿";
        });
      }

      // 切换音色（全局同步；若当前条正在播放则无缝切到新音色）
      guide.querySelectorAll(".voice-opt").forEach((vBtn) => {
        vBtn.addEventListener("click", () => {
          const nextVoice = vBtn.dataset.voice === "female" ? "female" : "male";
          if (appState.voice === nextVoice) return;
          appState.voice = nextVoice;
          saveState();
          syncVoiceControlsUI();
          if (activeAudioGuide) {
            const targetGuide = activeAudioGuide;
            const targetDur = durations[targetGuide.dataset.audioId] || 35;
            const curRatio = activeHtmlAudio && activeHtmlAudio.duration > 1
              ? activeHtmlAudio.currentTime / activeHtmlAudio.duration
              : 0;
            playGuide(targetGuide, targetDur, curRatio);
          }
        });
      });

      // 切换倍速
      const rateBtn = guide.querySelector(".voice-rate-btn");
      if (rateBtn) {
        rateBtn.addEventListener("click", () => {
          const idx = VOICE_RATES.indexOf(appState.voiceRate);
          appState.voiceRate = VOICE_RATES[(idx + 1) % VOICE_RATES.length];
          saveState();
          syncVoiceControlsUI();
          if (activeHtmlAudio) {
            activeHtmlAudio.playbackRate = appState.voiceRate;
          }
        });
      }

      // 点击进度条跳转并同步切换分镜
      if (bar) {
        bar.addEventListener("click", (e) => {
          const rect = bar.getBoundingClientRect();
          const ratio = Math.min(0.98, Math.max(0, (e.clientX - rect.left) / rect.width));
          syncAudioStageByRatio(guide, ratio);
          if (activeAudioGuide === guide && activeHtmlAudio && Number.isFinite(activeHtmlAudio.duration) && activeHtmlAudio.duration > 1) {
            activeHtmlAudio.currentTime = activeHtmlAudio.duration * ratio;
          } else {
            playGuide(guide, totalSec, ratio);
          }
        });
      }

      if (playBtn) {
        playBtn.addEventListener("click", () => {
          const isSame = activeAudioGuide === guide;
          if (isSame && activeHtmlAudio) {
            if (!activeHtmlAudio.paused) {
              activeHtmlAudio.pause();
              playBtn.textContent = "▶";
              return;
            } else {
              activeHtmlAudio.play().catch(() => {});
              playBtn.textContent = "⏸";
              setStageOpen(guide, true);
              return;
            }
          }
          if (isSame) {
            stopAllAudioGuides(true);
            timeEl.textContent = `00:00 / ${formatSec(totalSec)}`;
            return;
          }
          playGuide(guide, totalSec, 0);
        });
      }
    });

    // 默认启动第一段已展开舞台的微动画循环
    startStageAnimLoop();
  }

  /* =====================================================================
     3. 第①段：五大维度卡片 & SVG 互动解剖图
     ===================================================================== */
  const dimDetails = [
    {
      title: "维度 01 · 大盘与黄白线（决定你该买几成仓）",
      text: "A股最怕“赚了指数亏了钱”。看指数必须同时看全市场成交额（放量说明增量资金入场）与分时黄白线位置关系：黄线在上说明题材与中小盘活跃，白线在上说明权重护盘。",
      tags: ["全市场成交额", "上证黄白线剪刀差", "创业板/科创板弹性"]
    },
    {
      title: "维度 02 · 市场情绪周期（识别进攻期 vs 防守期）",
      text: "情绪有“冰点 → 启动 → 发酵 → 高潮 → 分歧 → 退潮”的循环。当炸板率 > 40%、跌停家数激增且昨日涨停溢价转负时，果断降仓防守。",
      tags: ["涨跌家数比", "炸板率 < 25%", "最高连板高度", "昨日涨停溢价"]
    },
    {
      title: "维度 03 · 板块梯队结构（只做主线，不做孤立脉冲）",
      text: "真正的赚钱主线一定具备完整梯队：情绪龙头打高度、大成交中军稳军心、低位首板做助攻。单只股票孤立拉升往往缺乏持续性。",
      tags: ["板块涨停家数", "龙头/中军/补涨梯队", "板块资金净流入"]
    },
    {
      title: "维度 04 · K线与量价位置（位置决定一切形态的含义）",
      text: "看懂单根 K 线不够，必须放到日线趋势位置中看：低位放量突破是资金建仓起点，高位天量长上影滞涨则往往是派发逃生信号。",
      tags: ["均线多头/空头排列", "换手率健康区间", "关键支撑与前高压力"]
    },
    {
      title: "维度 05 · 分时与五档盘口（精细化寻找买点与逃生点）",
      text: "大盘、板块、位置都合格后，最后才看分时和盘口：9:20 后集合竞价是否真抢筹、分时回踩均价黄线是否缩量止跌、卖一压单是被一口扫掉还是反复压制。",
      tags: ["9:20竞价分水岭", "均价黄线攻防", "外盘主买大单 B"]
    }
  ];

  function initDimCards() {
    const cards = document.querySelectorAll("#dimGrid .dim-card");
    const titleEl = document.getElementById("dimDetailTitle");
    const textEl = document.getElementById("dimDetailText");
    const tagsEl = document.getElementById("dimDetailTags");

    function selectDim(idx) {
      cards.forEach((c) => c.classList.toggle("selected", Number(c.dataset.dim) === idx));
      const d = dimDetails[idx];
      if (!d) return;
      titleEl.textContent = d.title;
      textEl.textContent = d.text;
      tagsEl.innerHTML = d.tags.map((t) => `<span class="tag-chip">${t}</span>`).join("");
    }

    cards.forEach((c) => {
      c.addEventListener("click", () => selectDim(Number(c.dataset.dim)));
      c.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectDim(Number(c.dataset.dim));
        }
      });
    });
  }

  // 互动解剖图数据
  const anatomyData = {
    intraday: {
      items: [
        {
          id: "white",
          label: "① 分时白线",
          tag: "即时价格",
          badgeClass: "signal-bull",
          title: "① 分时白线（每一笔即时成交价格）",
          desc: "白线把开盘后每一分钟的最新成交价连接起来，直接反映当前盘中资金最直接的情绪与攻防方向。",
          tip: "健康拉升的白线呈现“台阶式推进”或沿 35°~55° 斜率流畅上攻；垂直 90° 孤立脉冲拉升若不封板，往往容易冲高回落。",
          cx: 270, cy: 82
        },
        {
          id: "yellow",
          label: "② 均价黄线",
          tag: "成本生命线",
          badgeClass: "signal-warn",
          title: "② 均价黄线（当日全体买入者的平均持仓成本）",
          desc: "计算公式为「当日累计成交额 ÷ 累计成交股数」。只要白线在黄线上方，说明当天买入的大多数人处于盈利状态，抛压轻。",
          tip: "强势股回踩黄线缩量企稳是经典低吸观察点；一旦放量跌破黄线且 2 次反抽都站不回去，短线必须高度警惕转弱。",
          cx: 350, cy: 118
        },
        {
          id: "zero",
          label: "③ 昨收零轴",
          tag: "多空分水岭",
          badgeClass: "signal-warn",
          title: "③ 昨收参考虚线（0% 涨跌幅红绿分界线）",
          desc: "以昨日收盘价为基准画出的水平虚线。在线上方为红盘（上涨），在线下方为绿盘（水下下跌）。",
          tip: "早盘低开水下运行后，放量一举翻红冲过零轴且不再跌回水下，往往代表承接极强（水下转强信号）。",
          cx: 95, cy: 158
        },
        {
          id: "vol",
          label: "④ 分时量能柱",
          tag: "资金真实力度",
          badgeClass: "signal-bull",
          title: "④ 底部红绿成交量柱（每分钟成交手数）",
          desc: "上涨分钟多显示红色量柱，下跌分钟多显示绿色量柱。价格可以画图骗人，但成交量是真金白银堆出来的。",
          tip: "理想节奏是“拉升放量（高红柱）、回调缩量（矮绿柱）”。若创日内新高时量柱比前一波明显萎缩，即为“量价顶背离”。",
          cx: 248, cy: 232
        },
        {
          id: "pullback",
          label: "⑤ 缩量回踩企稳点",
          tag: "经典买点形态",
          badgeClass: "signal-bull",
          title: "⑤ 回踩均价黄线缩量止跌（良性换手）",
          desc: "第一波拉升后获利盘兑现导致股价回落，但回落到黄线附近成交量迅速萎缩，卖盘枯竭，随后再度放量启动第二波。",
          tip: "比起第一波盲目追高，等待回踩均价线确认支撑不破，盈亏比和胜率都显著更高。",
          cx: 205, cy: 132
        },
        {
          id: "limit",
          label: "⑥ 涨跌停板天花板",
          tag: "A股核心制度",
          badgeClass: "signal-bear",
          title: "⑥ 涨跌停价格限制（10% / 20% / 30%）",
          desc: "A股主板涨跌幅限制为 ±10%（ST 为 ±5%），创业板与科创板为 ±20%，北交所为 ±30%。封死涨停代表买盘绝对强势。",
          tip: "关注封单金额与盘中是否反复“炸板”（打开涨停）。多次炸板伴随巨额成交，往往意味着筹码松动分歧加大。",
          cx: 452, cy: 48
        }
      ],
      renderSvg(activeId) {
        const c = getThemeColors();
        const boxFill = c.isLight ? "#f8fafc" : "rgba(15,23,42,0.45)";
        const boxStroke = c.isLight ? "rgba(15,23,42,0.14)" : "rgba(148,163,184,0.18)";
        const dotIdleBg = c.isLight ? "#ffffff" : "#1e293b";
        const dotIdleTxt = c.isLight ? "#0f172a" : "#f8fafc";
        const dotActTxt = c.isLight ? "#ffffff" : "#031525";
        const items = anatomyData.intraday.items;
        const dots = items.map((it, idx) => {
          const isAct = it.id === activeId;
          return `
            <g class="hotspot-dot" data-hot-id="${it.id}">
              ${isAct ? `<circle cx="${it.cx}" cy="${it.cy}" r="18" fill="${c.isLight ? "rgba(2,132,199,0.22)" : "rgba(56,189,248,0.28)"}" />` : ""}
              <circle cx="${it.cx}" cy="${it.cy}" r="11" fill="${isAct ? c.accent : dotIdleBg}" stroke="${isAct ? (c.isLight ? "#0f172a" : "#ffffff") : c.accent}" stroke-width="2" />
              <text x="${it.cx}" y="${it.cy + 4}" text-anchor="middle" fill="${isAct ? dotActTxt : dotIdleTxt}" font-size="11" font-weight="800">${idx + 1}</text>
            </g>`;
        }).join("");

        return `
        <svg viewBox="0 0 520 280" role="img" aria-label="A股分时图核心要素交互解剖图">
          <defs>
            <linearGradient id="intraGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${c.accent}" stop-opacity="0.24" />
              <stop offset="100%" stop-color="${c.accent}" stop-opacity="0.01" />
            </linearGradient>
          </defs>
          <!-- 背景网格 -->
          <rect x="34" y="20" width="460" height="165" rx="6" fill="${boxFill}" stroke="${boxStroke}" />
          <rect x="34" y="195" width="460" height="65" rx="6" fill="${boxFill}" stroke="${boxStroke}" />
          <!-- 涨停线 -->
          <line x1="34" y1="48" x2="494" y2="48" stroke="rgba(239,68,68,0.45)" stroke-dasharray="4 4" />
          <text x="40" y="43" fill="${c.up}" font-size="10">+10% 涨停板上限</text>
          <!-- 昨收零轴 -->
          <line x1="34" y1="158" x2="494" y2="158" stroke="${c.zeroLine}" stroke-dasharray="5 4" stroke-width="1.3" />
          <text x="40" y="153" fill="${c.axisText}" font-size="10">0.00% 昨收零轴</text>
          <!-- 分时面积与即时价线 -->
          <path d="M40,152 L85,134 L125,108 L165,116 L205,132 L248,96 L295,78 L355,82 L410,60 L460,48 L488,48 L488,185 L40,185 Z" fill="url(#intraGrad)" />
          <polyline points="40,152 85,134 125,108 165,116 205,132 248,96 295,78 355,82 410,60 460,48 488,48" fill="none" stroke="${c.priceLine}" stroke-width="2.4" stroke-linejoin="round" />
          <!-- 均价黄线 -->
          <polyline points="40,154 85,146 125,136 165,131 205,133 248,125 295,118 355,114 410,104 460,96 488,92" fill="none" stroke="${c.avgLine}" stroke-width="2.1" />
          <!-- 成交量柱 -->
          <g>
            <rect x="48" y="216" width="10" height="42" fill="${c.up}" rx="2" />
            <rect x="78" y="224" width="10" height="34" fill="${c.up}" rx="2" />
            <rect x="116" y="206" width="10" height="52" fill="${c.up}" rx="2" />
            <rect x="158" y="240" width="10" height="18" fill="${c.down}" rx="2" />
            <rect x="198" y="245" width="10" height="13" fill="${c.down}" rx="2" />
            <rect x="242" y="202" width="12" height="56" fill="${c.up}" rx="2" />
            <rect x="290" y="218" width="10" height="40" fill="${c.up}" rx="2" />
            <rect x="348" y="236" width="10" height="22" fill="${c.down}" rx="2" />
            <rect x="404" y="210" width="12" height="48" fill="${c.up}" rx="2" />
            <rect x="454" y="200" width="12" height="58" fill="${c.up}" rx="2" />
          </g>
          <!-- 时间轴标签 -->
          <text x="40" y="274" fill="${c.axisText}" font-size="10">09:30</text>
          <text x="245" y="274" fill="${c.axisText}" font-size="10">11:30/13:00</text>
          <text x="462" y="274" fill="${c.axisText}" font-size="10">15:00</text>
          ${dots}
        </svg>`;
      }
    },
    auction: {
      items: [
        {
          id: "phase1",
          label: "① 9:15-9:20 试盘演戏区",
          tag: "允许撤单",
          badgeClass: "signal-warn",
          title: "① 9:15-9:20 可撤单试盘区（真假难辨）",
          desc: "这 5 分钟既可以挂单也可以随时撤单。主力常把价格顶到涨停板测试上方抛压，或吸引短线客排队，9:19:55 突然撤单。",
          tip: "职业选手 9:15-9:19 只记录谁在异动，绝不以 9:20 前的价格作为下单依据。",
          cx: 120, cy: 56
        },
        {
          id: "line920",
          label: "② 9:20 不可撤单红线",
          tag: "多空分水岭",
          badgeClass: "signal-bull",
          title: "② 9:20:00 不可撤单分水岭（现原形时刻）",
          desc: "9:20 之后所有委托不可撤单！虚挂的假单全部在 9:19:50–9:20:00 撤离，留下的才是真金白银愿意成交的资金。",
          tip: "重点盯 9:20 一过“没撤单甚至继续加单抬价”的标的，这才是真正的强预期信号。",
          cx: 245, cy: 112
        },
        {
          id: "unmatch",
          label: "③ 红/绿未匹配量虚柱",
          tag: "供需失衡度",
          badgeClass: "signal-bull",
          title: "③ 上方红/绿未匹配量（等待抢筹 vs 等待核出）",
          desc: "竞价量柱分两截：下方实心柱代表当前价格能撮合成交的量；上方淡色/虚框柱代表未成交的排队买单（红）或排队卖单（绿）。",
          tip: "9:20 后底部匹配红柱递增 + 上方持续挂着红色未匹配买单，说明买盘供不应求，开盘极易秒拉。",
          cx: 345, cy: 204
        },
        {
          id: "snipe924",
          label: "④ 9:24:50 尾秒抢筹/核按钮",
          tag: "最后10秒偷袭",
          badgeClass: "signal-warn",
          title: "④ 9:24:50–9:25:00 尾秒偷袭（主力亮底牌）",
          desc: "不少顶级游资和量化资金为了隐藏意图，会刻意压到最后 10 秒才砸进数千万抢筹单（把开盘价猛抬 2%~4%）或直接挂跌停核出。",
          tip: "尾秒抢筹若伴随昨日成交额 10%~20% 的爆量且板块助攻，常是高确定性的“弱转强”起点。",
          cx: 458, cy: 76
        },
        {
          id: "ratio",
          label: "⑤ 开盘爆量比 ≥ 10%",
          tag: "核心量化公式",
          badgeClass: "signal-bull",
          title: "⑤ 开盘爆量比（今日竞价金额 ÷ 昨日全天成交额）",
          desc: "竞价金额绝对值需要结合昨日体量来看：小票竞价 3000 万可能已经爆量，而百亿中军需要竞价 5~15 亿才算真放量。",
          tip: "一般个股竞价占昨日成交额 2%~5% 为正常；达到 10%~20% 属于强资金共识爆量；超过 30% 则警惕开盘一致过头反被砸。",
          cx: 418, cy: 234
        }
      ],
      renderSvg(activeId) {
        const c = getThemeColors();
        const boxFill = c.isLight ? "#f8fafc" : "rgba(15,23,42,0.45)";
        const boxStroke = c.isLight ? "rgba(15,23,42,0.14)" : "rgba(148,163,184,0.18)";
        const dotIdleBg = c.isLight ? "#ffffff" : "#1e293b";
        const dotIdleTxt = c.isLight ? "#0f172a" : "#f8fafc";
        const dotActTxt = c.isLight ? "#ffffff" : "#031525";
        const items = anatomyData.auction.items;
        const dots = items.map((it, idx) => {
          const isAct = it.id === activeId;
          return `
            <g class="hotspot-dot" data-hot-id="${it.id}">
              ${isAct ? `<circle cx="${it.cx}" cy="${it.cy}" r="18" fill="${c.isLight ? "rgba(2,132,199,0.22)" : "rgba(56,189,248,0.28)"}" />` : ""}
              <circle cx="${it.cx}" cy="${it.cy}" r="11" fill="${isAct ? c.accent : dotIdleBg}" stroke="${isAct ? (c.isLight ? "#0f172a" : "#ffffff") : c.accent}" stroke-width="2" />
              <text x="${it.cx}" y="${it.cy + 4}" text-anchor="middle" fill="${isAct ? dotActTxt : dotIdleTxt}" font-size="11" font-weight="800">${idx + 1}</text>
            </g>`;
        }).join("");

        return `
        <svg viewBox="0 0 520 280" role="img" aria-label="A股盘前集合竞价9:15至9:25专业图谱解剖">
          <rect x="34" y="20" width="460" height="158" rx="6" fill="${boxFill}" stroke="${boxStroke}" />
          <rect x="34" y="188" width="460" height="72" rx="6" fill="${boxFill}" stroke="${boxStroke}" />
          <!-- 9:15-9:20 可撤单底色 -->
          <rect x="34" y="20" width="211" height="158" fill="rgba(245,158,11,0.09)" />
          <rect x="245" y="20" width="249" height="158" fill="rgba(56,189,248,0.07)" />
          <line x1="245" y1="20" x2="245" y2="260" stroke="${c.avgLine}" stroke-width="1.8" stroke-dasharray="5 4" />
          <text x="44" y="36" fill="${c.avgLine}" font-size="10.5" font-weight="700">9:15-9:20 可撤单试盘区</text>
          <text x="255" y="36" fill="${c.accent}" font-size="10.5" font-weight="700">9:20-9:25 不可撤单真撮合</text>
          <!-- 昨收零轴 -->
          <line x1="34" y1="146" x2="494" y2="146" stroke="${c.zeroLine}" stroke-dasharray="4 4" />
          <text x="40" y="142" fill="${c.axisText}" font-size="9.5">0% 昨收</text>
          <!-- 竞价价格点迹线 -->
          <polyline points="46,132 76,56 120,56 185,56 238,60 248,136 285,126 335,114 390,104 440,94 458,76 484,68" fill="none" stroke="${c.priceLine}" stroke-width="2.4" stroke-linejoin="round" />
          <!-- 匹配量实心柱 + 上方未匹配量虚柱 -->
          <g>
            <rect x="72" y="236" width="12" height="22" fill="${c.up}" rx="2" />
            <rect x="72" y="206" width="12" height="26" fill="none" stroke="${c.up}" stroke-dasharray="2 2" rx="2" />
            <rect x="132" y="238" width="12" height="20" fill="${c.up}" rx="2" />
            <rect x="192" y="235" width="12" height="23" fill="${c.up}" rx="2" />
            <rect x="248" y="230" width="14" height="28" fill="${c.down}" rx="2" />
            <rect x="292" y="224" width="14" height="34" fill="${c.up}" rx="2" />
            <rect x="338" y="216" width="14" height="42" fill="${c.up}" rx="2" />
            <rect x="338" y="196" width="14" height="17" fill="rgba(239,68,68,0.28)" stroke="${c.up}" stroke-dasharray="2 2" rx="2" />
            <rect x="394" y="210" width="14" height="48" fill="${c.up}" rx="2" />
            <rect x="448" y="198" width="16" height="60" fill="${c.up}" rx="2" />
            <rect x="448" y="190" width="16" height="7" fill="rgba(239,68,68,0.35)" stroke="${c.up}" rx="1" />
          </g>
          <text x="40" y="274" fill="${c.axisText}" font-size="10">09:15</text>
          <text x="234" y="274" fill="${c.avgLine}" font-size="10" font-weight="700">09:20</text>
          <text x="456" y="274" fill="${c.up}" font-size="10" font-weight="700">09:25</text>
          ${dots}
        </svg>`;
      }
    },
    kline: {
      items: [
        {
          id: "bullBody",
          label: "① 红阳线实体",
          tag: "多头主导",
          badgeClass: "signal-bull",
          title: "① 红色阳线实体（收盘价 > 开盘价）",
          desc: "A股采用“红涨绿跌”规范。实体的下沿是开盘价，上沿是收盘价；红色实体越长，说明当日多头攻势越猛烈、买盘意愿越强。",
          tip: "低位或突破关键压力位时出现“光头光脚大阳线”配合放量，是极强的多头进攻信号。",
          cx: 155, cy: 140
        },
        {
          id: "upperShadow",
          label: "② 长上影线",
          tag: "上方抛压",
          badgeClass: "signal-warn",
          title: "② 上影线（盘中最高价与实体上沿之差）",
          desc: "代表股价盘中一度冲高，但在高位遭遇空头抛压被打回。上影线越长，说明上方套牢盘或获利兑现压力越重。",
          tip: "务必结合位置判断：低位突破初期常为“试盘仙人指路”；连涨高位放巨量长上影则是典型“见顶避雷针”。",
          cx: 155, cy: 62
        },
        {
          id: "lowerShadow",
          label: "③ 长下影线",
          tag: "下方承接",
          badgeClass: "signal-bull",
          title: "③ 下影线（实体下沿与盘中最低价之差）",
          desc: "代表盘中曾大幅下探，但在低位引发强劲抄底买盘把股价重新拉起，体现该价位存在强支撑与承接力。",
          tip: "连续回调到重要均线（MA20/MA60）处出现放量长下影“探底针”，往往预示短期止跌企稳。",
          cx: 155, cy: 222
        },
        {
          id: "bearBody",
          label: "④ 绿阴线实体",
          tag: "空头主导",
          badgeClass: "signal-bear",
          title: "④ 绿色阴线实体（收盘价 < 开盘价）",
          desc: "实体上沿为开盘价，下沿为收盘价。大阴线伴随放量意味着恐慌抛售或主力决绝出逃；缩量小阴线则多为获利回吐洗盘。",
          tip: "警惕“高位巨量阴包阳”（反包吞没前一日大阳线），这是短线筹码全面派发的强烈离场警告。",
          cx: 355, cy: 140
        },
        {
          id: "doji",
          label: "⑤ 十字星（多空平衡）",
          tag: "变盘节点",
          badgeClass: "signal-warn",
          title: "⑤ 十字星（开盘价 ≈ 收盘价）",
          desc: "全天激烈博弈后多空暂时打成平手，是趋势即将选择方向或发生转折的经典警示灯。",
          tip: "高位放量十字星 = 滞涨变盘预警；下跌末期极度缩量的地量十字星 = 抛压枯竭筑底信号。",
          cx: 458, cy: 138
        }
      ],
      renderSvg(activeId) {
        const c = getThemeColors();
        const boxFill = c.isLight ? "#f8fafc" : "rgba(15,23,42,0.45)";
        const boxStroke = c.isLight ? "rgba(15,23,42,0.14)" : "rgba(148,163,184,0.18)";
        const dotIdleBg = c.isLight ? "#ffffff" : "#1e293b";
        const dotIdleTxt = c.isLight ? "#0f172a" : "#f8fafc";
        const dotActTxt = c.isLight ? "#ffffff" : "#031525";
        const items = anatomyData.kline.items;
        const dots = items.map((it, idx) => {
          const isAct = it.id === activeId;
          return `
            <g class="hotspot-dot" data-hot-id="${it.id}">
              ${isAct ? `<circle cx="${it.cx}" cy="${it.cy}" r="18" fill="${c.isLight ? "rgba(2,132,199,0.22)" : "rgba(56,189,248,0.28)"}" />` : ""}
              <circle cx="${it.cx}" cy="${it.cy}" r="11" fill="${isAct ? c.accent : dotIdleBg}" stroke="${isAct ? (c.isLight ? "#0f172a" : "#ffffff") : c.accent}" stroke-width="2" />
              <text x="${it.cx}" y="${it.cy + 4}" text-anchor="middle" fill="${isAct ? dotActTxt : dotIdleTxt}" font-size="11" font-weight="800">${idx + 1}</text>
            </g>`;
        }).join("");

        return `
        <svg viewBox="0 0 520 280" role="img" aria-label="单根K线多空力量解剖图">
          <rect x="24" y="18" width="472" height="244" rx="8" fill="${boxFill}" stroke="${boxStroke}" />
          <!-- 左侧红阳线 -->
          <text x="155" y="38" text-anchor="middle" fill="${c.up}" font-size="12" font-weight="700">阳线（收 > 开 · 红涨）</text>
          <line x1="155" y1="50" x2="155" y2="236" stroke="${c.up}" stroke-width="3" />
          <rect x="128" y="96" width="54" height="92" rx="4" fill="${c.up}" />
          <text x="64" y="58" fill="${c.axisText}" font-size="10">最高价 →</text>
          <text x="64" y="102" fill="${c.up}" font-size="10" font-weight="700">收盘价 →</text>
          <text x="64" y="191" fill="${c.axisText}" font-size="10">开盘价 →</text>
          <text x="64" y="236" fill="${c.axisText}" font-size="10">最低价 →</text>

          <!-- 中间绿阴线 -->
          <text x="355" y="38" text-anchor="middle" fill="${c.down}" font-size="12" font-weight="700">阴线（收 < 开 · 绿跌）</text>
          <line x1="355" y1="55" x2="355" y2="232" stroke="${c.down}" stroke-width="3" />
          <rect x="328" y="96" width="54" height="92" rx="4" fill="${c.down}" />
          <text x="266" y="102" fill="${c.axisText}" font-size="10">开盘价 →</text>
          <text x="266" y="191" fill="${c.down}" font-size="10" font-weight="700">收盘价 →</text>

          <!-- 右侧十字星 -->
          <text x="458" y="75" text-anchor="middle" fill="${c.avgLine}" font-size="11" font-weight="700">十字星</text>
          <line x1="458" y1="92" x2="458" y2="188" stroke="${c.avgLine}" stroke-width="2.5" />
          <line x1="442" y1="138" x2="474" y2="138" stroke="${c.avgLine}" stroke-width="4" />
          <text x="458" y="206" text-anchor="middle" fill="${c.axisText}" font-size="10">多空平衡变盘点</text>

          ${dots}
        </svg>`;
      }
    }
  };

  let currentAnatomyMode = "intraday";
  let currentAnatomyHotId = "white";

  function renderAnatomy() {
    const modeData = anatomyData[currentAnatomyMode];
    const stage = document.getElementById("anatomySvgStage");
    const pills = document.getElementById("anatomyPills");
    const activeItem = modeData.items.find((x) => x.id === currentAnatomyHotId) || modeData.items[0];
    currentAnatomyHotId = activeItem.id;

    stage.innerHTML = modeData.renderSvg(activeItem.id);
    pills.innerHTML = modeData.items.map((it) =>
      `<button class="hotspot-pill ${it.id === activeItem.id ? "active" : ""}" type="button" data-hot-id="${it.id}">${it.label}</button>`
    ).join("");

    const tagEl = document.getElementById("anatomyTag");
    tagEl.textContent = activeItem.tag;
    tagEl.className = "signal-badge " + activeItem.badgeClass;
    document.getElementById("anatomyTitle").textContent = activeItem.title;
    document.getElementById("anatomyDesc").textContent = activeItem.desc;
    document.getElementById("anatomyTip").textContent = activeItem.tip;

    // 绑定点击事件
    stage.querySelectorAll("[data-hot-id]").forEach((el) => {
      el.addEventListener("click", () => {
        currentAnatomyHotId = el.dataset.hotId;
        renderAnatomy();
      });
    });
    pills.querySelectorAll("[data-hot-id]").forEach((el) => {
      el.addEventListener("click", () => {
        currentAnatomyHotId = el.dataset.hotId;
        renderAnatomy();
      });
    });
  }

  function initAnatomy() {
    document.querySelectorAll("#anatomyTabs .tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#anatomyTabs .tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentAnatomyMode = btn.dataset.anatomy;
        currentAnatomyHotId = anatomyData[currentAnatomyMode].items[0].id;
        renderAnatomy();
      });
    });
    renderAnatomy();
  }

  /* =====================================================================
     4. 第②段核心动画实验室 ①：分时 + 五档盘口 + 逐笔成交三屏联动引擎
     ===================================================================== */
  function buildIntradaySeries(prevClose, keyPoints, totalSteps, volProfile, startMin, stepMin) {
    const frames = [];
    let cumAmt = 0;
    let cumVol = 0;

    for (let i = 0; i < totalSteps; i++) {
      const t = i / (totalSteps - 1);
      // 线性插值关键控制点
      let p1 = keyPoints[0], p2 = keyPoints[keyPoints.length - 1];
      for (let k = 0; k < keyPoints.length - 1; k++) {
        if (t >= keyPoints[k].t && t <= keyPoints[k + 1].t) {
          p1 = keyPoints[k];
          p2 = keyPoints[k + 1];
          break;
        }
      }
      const local = p2.t === p1.t ? 0 : (t - p1.t) / (p2.t - p1.t);
      const wave = Math.sin(i * 1.15) * 0.0016;
      const pct = p1.pct + (p2.pct - p1.pct) * local + (i === 0 ? 0 : wave);
      const price = +(prevClose * (1 + pct)).toFixed(2);
      const vol = Math.max(80, Math.round(volProfile(t, i)));
      cumVol += vol;
      cumAmt += price * vol;
      const avg = +(cumAmt / cumVol).toFixed(2);

      // 计算时间戳
      let mins = startMin + Math.round(i * stepMin);
      if (startMin >= 570 && mins > 690) mins += 90; // 跨过 11:30-13:00 午休
      const hh = String(Math.floor(mins / 60)).padStart(2, "0");
      const mm = String(mins % 60).padStart(2, "0");
      const prevPrice = i > 0 ? frames[i - 1].price : prevClose;

      frames.push({
        idx: i,
        time: `${hh}:${mm}`,
        price,
        avg,
        pct: +(((price - prevClose) / prevClose) * 100).toFixed(2),
        vol,
        isUp: price >= prevPrice,
        turnover: +((cumVol / 65000) * 100).toFixed(2),
        volRatio: +(1.2 + (vol / 900) * 1.4).toFixed(1)
      });
    }
    return frames;
  }

  const intradayScenarios = {
    auction: {
      name: "教学标的 · 竞价试盘演示 (模拟)",
      prevClose: 20.00,
      isAuction: true,
      frames: buildIntradaySeries(
        20.00,
        [
          { t: 0.00, pct: 0.02 },
          { t: 0.14, pct: 0.098 },
          { t: 0.36, pct: 0.10 },
          { t: 0.48, pct: 0.096 },
          { t: 0.51, pct: 0.012 }, // 9:20 撤单原形毕露！
          { t: 0.68, pct: 0.024 },
          { t: 0.85, pct: 0.036 },
          { t: 1.00, pct: 0.042 }
        ],
        48,
        (t) => (t < 0.49 ? 180 + Math.sin(t * 14) * 60 : t < 0.55 ? 620 : 480 + t * 950),
        555, // 09:15
        10 / 47
      ),
      events: [
        { idx: 8, text: "9:16 虚挂涨停(可撤)", color: "#f59e0b" },
        { idx: 24, text: "9:20 撤单现原形!", color: "#10b981" },
        { idx: 44, text: "9:24:50 尾秒真抢筹!", color: "#ef4444" }
      ],
      narrate(f, idx) {
        if (idx < 22) {
          return {
            badge: "9:15-9:20 可撤单区",
            text: "⚠️ 9:15-9:20 允许撤单：买一虚挂巨量涨停单、上方挂红色未匹配虚柱吸引跟风，切勿轻信！",
            obMode: "fakeBid"
          };
        }
        if (idx < 30) {
          return {
            badge: "9:20 分水岭撤单",
            text: "🚨 9:20 不可撤单红线一到，虚挂涨停大单瞬间撤走！匹配价从 +10% 骤降至 +1.2%，竞价演戏原形毕露。",
            obMode: "cancelDrop"
          };
        }
        if (idx < 41) {
          return {
            badge: "9:21-9:24 真实撮合",
            text: "9:20 后进入不可撤单真实撮合区，底部匹配量红柱逐步增厚，匹配价从 +1.2% 稳步抬升至 +3.4%。",
            obMode: "support"
          };
        }
        return {
          badge: "9:24:50 尾秒抢筹",
          text: "✅ 最后 10 秒大资金集中扫单，匹配量柱猛增且竞价爆量比突破 12%，高开 +4.2% 确立真资金强共识！",
          obMode: "realBuy"
        };
      }
    },
    healthy: {
      name: "教学标的 · 阶梯主升龙头 (模拟)",
      prevClose: 25.00,
      isAuction: false,
      frames: buildIntradaySeries(
        25.00,
        [
          { t: 0.00, pct: 0.015 },
          { t: 0.16, pct: 0.048 },
          { t: 0.30, pct: 0.032 }, // 回踩均价线
          { t: 0.52, pct: 0.072 },
          { t: 0.68, pct: 0.062 }, // 二次回踩不破
          { t: 0.88, pct: 0.098 },
          { t: 1.00, pct: 0.10 }
        ],
        60,
        (t) => {
          if (t < 0.18) return 1100 + Math.sin(t * 25) * 280;
          if (t < 0.33) return 320; // 缩量回踩
          if (t < 0.55) return 1350;
          if (t < 0.70) return 380; // 二次缩量
          return 1550;
        },
        570,
        240 / 59
      ),
      events: [
        { idx: 18, text: "缩量回踩黄线企稳", color: "#38bdf8" },
        { idx: 31, text: "放量突破前高", color: "#ef4444" },
        { idx: 54, text: "大单扫板封涨停", color: "#ef4444" }
      ],
      narrate(f, idx) {
        if (idx < 12) return { badge: "早盘放量拉升", text: "开盘放量拉起，分时白线迅速站稳均价黄线上方，主动性买单（B）密集出现。", obMode: "realBuy" };
        if (idx < 22) return { badge: "回踩黄线买点", text: "💡 黄金观察点：获利盘回吐使白线回踩均价黄线，但成交量明显萎缩，黄线支撑稳如泰山！", obMode: "support" };
        if (idx < 45) return { badge: "二波放量突破", text: "买盘再度发力放量突破早盘高点，五档卖盘压单被大单连续一口吞掉，典型的健康主升结构。", obMode: "realBuy" };
        return { badge: "强封涨停", text: "✅ 放量封死涨停板，买一封单持续增厚，多头情绪完全达成一致。", obMode: "limitUp" };
      }
    },
    trap: {
      name: "教学标的 · 高位诱多钓鱼线 (模拟)",
      prevClose: 30.00,
      isAuction: false,
      frames: buildIntradaySeries(
        30.00,
        [
          { t: 0.00, pct: 0.022 },
          { t: 0.18, pct: 0.068 },
          { t: 0.34, pct: 0.045 },
          { t: 0.46, pct: 0.074 }, // 创微新高但量能背离！
          { t: 0.62, pct: 0.025 }, // 跌破均价线
          { t: 0.74, pct: 0.036 }, // 反抽黄线不过
          { t: 1.00, pct: -0.028 } // 跳水翻绿
        ],
        60,
        (t) => {
          if (t < 0.20) return 1450;
          if (t < 0.36) return 680;
          if (t < 0.50) return 520; // 新高缩量背离
          if (t < 0.72) return 1180; // 放量跌破均价线
          return 1320;
        },
        570,
        240 / 59
      ),
      events: [
        { idx: 27, text: "创新高但量能腰斩!", color: "#f59e0b" },
        { idx: 37, text: "放量跌破均价黄线", color: "#10b981" },
        { idx: 45, text: "反抽不过=逃生点", color: "#10b981" }
      ],
      narrate(f, idx) {
        if (idx < 14) return { badge: "急拉诱多", text: "早盘突然直线急拉 +6.8%，制造逼空假象吸引追涨散户跟风，但迟迟不封板。", obMode: "fakeBid" };
        if (idx < 31) return { badge: "量价顶背离", text: "⚠️ 高度警戒！第二波冲到 +7.4% 创微新高，但下方量柱却比第一波小了一半，主力已停止向上扫货！", obMode: "fakeBid" };
        if (idx < 46) return { badge: "跌破均价线", text: "🚨 放量跌破均价黄线且反抽受阻于黄线下方，五档卖一压单沉重、绿色主卖大单（S）连续砸出，这是最后从容离场点！", obMode: "dump" };
        return { badge: "钓鱼出货完成", text: "股价单边跳水翻绿至 -2.8%，早盘高位追涨的筹码全线被套，牢记“不追高位无量脉冲”。", obMode: "dump" };
      }
    },
    wash: {
      name: "教学标的 · 水下深V强承接 (模拟)",
      prevClose: 18.50,
      isAuction: false,
      frames: buildIntradaySeries(
        18.50,
        [
          { t: 0.00, pct: -0.025 },
          { t: 0.16, pct: -0.058 },
          { t: 0.28, pct: -0.046 },
          { t: 0.45, pct: -0.012 },
          { t: 0.62, pct: 0.018 }, // 放量翻红站上黄线
          { t: 0.78, pct: 0.012 },
          { t: 1.00, pct: 0.054 }
        ],
        60,
        (t) => {
          if (t < 0.20) return 1150;
          if (t < 0.35) return 700;
          if (t < 0.68) return 1480; // 放量拉升翻红
          return 1120;
        },
        570,
        240 / 59
      ),
      events: [
        { idx: 10, text: "恐慌杀跌大单抄底", color: "#38bdf8" },
        { idx: 35, text: "放量翻红站稳零轴", color: "#ef4444" },
        { idx: 47, text: "回踩零轴不破确认", color: "#ef4444" }
      ],
      narrate(f, idx) {
        if (idx < 14) return { badge: "恐慌低开下杀", text: "受隔夜分歧影响低开下杀至 -5.8%，浮筹恐慌割肉涌出，但仔细看五档下方开始出现真金白银承接。", obMode: "cancelDrop" };
        if (idx < 34) return { badge: "水下放量拐头", text: "底部放出密集红色主动买单（B），白线强势上穿均价黄线并向昨收零轴发起冲击。", obMode: "support" };
        return { badge: "深V翻红确立", text: "✅ 放量翻红突破零轴并站稳均价线上方，完成“弱转强”承接确认，筹码完成充分换手。", obMode: "realBuy" };
      }
    },
    rebound: {
      name: "教学标的 · 涨停烂板回封博弈 (模拟)",
      prevClose: 22.00,
      isAuction: false,
      frames: buildIntradaySeries(
        22.00,
        [
          { t: 0.00, pct: 0.032 },
          { t: 0.14, pct: 0.099 },
          { t: 0.28, pct: 0.10 },  // 首封涨停
          { t: 0.42, pct: 0.064 }, // 炸板分歧回踩黄线
          { t: 0.56, pct: 0.058 }, // 均价黄线强承接
          { t: 0.72, pct: 0.098 }, // 机构少笔大单回封
          { t: 1.00, pct: 0.10 }
        ],
        60,
        (t) => {
          if (t < 0.16) return 1300;
          if (t < 0.30) return 260;  // 封板缩量
          if (t < 0.48) return 1650; // 炸板爆量分歧
          if (t < 0.60) return 520;  // 缩量企稳
          if (t < 0.76) return 1800; // 爆量扫板回封
          return 180;
        },
        570,
        240 / 59
      ),
      events: [
        { idx: 10, text: "早盘首封涨停", color: "#ef4444" },
        { idx: 25, text: "封单骤减炸板分歧!", color: "#f59e0b" },
        { idx: 44, text: "大单少笔爆量回封!", color: "#ef4444" }
      ],
      narrate(f, idx) {
        if (idx < 17) return { badge: "早盘首封涨停", text: "早盘放量迅速封板，但此时封成比不足 8%，前期获利筹码尚未充分换手。", obMode: "limitUp" };
        if (idx < 33) return { badge: "炸板爆量洗筹", text: "⚠️ 卖盘砸开涨停（炸板），注意观察右侧逐笔明细：散户恐慌多笔卖出(S)，但回落到均价黄线(+5.8%)后跌不动了！", obMode: "cancelDrop" };
        if (idx < 45) return { badge: "回踩黄线二波扫货", text: "💡 核心专业信号：黄线附近缩量止跌后，逐笔明细突然出现 2~4 笔组成的千手级红色大买单(B★)，强力反攻涨停板！", obMode: "realBuy" };
        return { badge: "换手充分强回封", text: "✅ 炸板完成充分换手后二次爆量回封，封单比跃升至 18%+，筹码结构比一字缩量板更扎实。", obMode: "limitUp" };
      }
    }
  };

  let simScenarioKey = "auction";
  let simFrameIdx = 12;
  let simPlaying = true;
  let simSpeed = 1;

  function renderOrderbookAndTape(frame, obMode) {
    const askBox = document.getElementById("askRows");
    const bidBox = document.getElementById("bidRows");
    const tapeBox = document.getElementById("tapeList");
    const weibiEl = document.getElementById("simWeibi");
    if (!askBox || !bidBox || !tapeBox) return;

    const p = frame.price;
    const seed = frame.idx * 37 + 13;
    const rnd = (n, base, amp) => Math.max(20, Math.round(base + ((seed * (n + 3)) % amp)));

    let asks = [5, 4, 3, 2, 1].map((lv) => ({
      lv: `卖${lv}`,
      price: (p + lv * 0.01).toFixed(2),
      vol: rnd(lv, 180, 420),
      big: false
    }));
    let bids = [1, 2, 3, 4, 5].map((lv) => ({
      lv: `买${lv}`,
      price: (p - (lv - 1) * 0.01).toFixed(2),
      vol: rnd(lv + 7, 200, 460),
      big: false
    }));

    if (obMode === "fakeBid") {
      bids[1].vol = 3850; bids[1].big = true;
      bids[2].vol = 2940; bids[2].big = true;
      asks[4].vol = 980;
    } else if (obMode === "cancelDrop") {
      bids[0].vol = 65; bids[1].vol = 90;
      asks[4].vol = 2480; asks[4].big = true;
      asks[3].vol = 1820; asks[3].big = true;
    } else if (obMode === "realBuy") {
      bids[0].vol = 1650; bids[0].big = true;
      asks[4].vol = 240;
    } else if (obMode === "limitUp") {
      asks.forEach((a) => { a.vol = 0; a.price = "--"; });
      bids[0].vol = 18600; bids[0].big = true;
    } else if (obMode === "dump") {
      asks[4].vol = 3120; asks[4].big = true;
      asks[3].vol = 2240; asks[3].big = true;
      bids[0].vol = 110;
    }

    const maxVol = Math.max(800, ...asks.map((a) => a.vol), ...bids.map((b) => b.vol));
    const sumAsk = asks.reduce((s, a) => s + a.vol, 0);
    const sumBid = bids.reduce((s, b) => s + b.vol, 0);
    const weibi = sumAsk + sumBid > 0 ? (((sumBid - sumAsk) / (sumBid + sumAsk)) * 100).toFixed(1) : "0.0";

    weibiEl.textContent = (Number(weibi) >= 0 ? "+" : "") + weibi + "%";
    weibiEl.className = "mono " + (Number(weibi) >= 0 ? "text-up" : "text-down");

    askBox.innerHTML = asks.map((a) => `
      <div class="ob-row ${a.big ? "big-order" : ""}">
        <span style="color:var(--text-muted);">${a.lv}</span>
        <span class="text-down">${a.price}</span>
        <div class="ob-bar-bg"><div class="ob-bar-fill ask" style="width:${Math.min(100, (a.vol / maxVol) * 100)}%"></div></div>
        <span style="text-align:right;">${a.vol || "--"}</span>
      </div>`).join("");

    bidBox.innerHTML = bids.map((b) => `
      <div class="ob-row ${b.big ? "big-order" : ""}">
        <span style="color:var(--text-muted);">${b.lv}</span>
        <span class="text-up">${b.price}</span>
        <div class="ob-bar-bg"><div class="ob-bar-fill bid" style="width:${Math.min(100, (b.vol / maxVol) * 100)}%"></div></div>
        <span style="text-align:right;">${b.vol}</span>
      </div>`).join("");

    // Level-2 逐笔成交明细（含 现手 + 笔数 + 均笔定性标签）
    const tapes = [];
    for (let k = 0; k < 6; k++) {
      const isBuy = obMode === "dump" || obMode === "cancelDrop"
        ? (k % 4 === 0)
        : (obMode === "fakeBid" ? (k % 2 === 1) : (k % 4 !== 3));
      const lots = (obMode === "realBuy" || obMode === "limitUp") && k < 2
        ? 720 + ((seed + k * 91) % 680)
        : (obMode === "dump" && k < 2 ? 780 + ((seed + k * 77) % 620) : 45 + ((seed + k * 43) % 280));
      // 关键教学点：大单少笔 = 机构/大户扫货；多笔 = 散户拥挤或量化拆单
      let ticks = 14 + ((seed + k * 19) % 34);
      let tag = isBuy ? "散户买 B" : "散户卖 S";
      if (lots >= 500 && isBuy) {
        ticks = 2 + ((seed + k) % 4);
        tag = "机构扫货 B★";
      } else if (lots >= 500 && !isBuy) {
        ticks = 3 + ((seed + k) % 5);
        tag = "主力砸盘 S▼";
      } else if (obMode === "fakeBid" && !isBuy && k < 3) {
        ticks = 6 + (k * 2);
        tag = "托单暗出 S";
      } else if (lots >= 220 && isBuy) {
        ticks = 4 + (k % 3);
        tag = "拖拉机单 B";
      }
      const sec = String((55 - k * 8 + 60) % 60).padStart(2, "0");
      tapes.push({
        time: `${frame.time}:${sec}`,
        price: (p + (isBuy ? 0.01 : -0.01) * (k % 2)).toFixed(2),
        lots,
        ticks,
        isBuy,
        tag,
        isBig: lots >= 500
      });
    }

    tapeBox.innerHTML = tapes.map((tp) => `
      <div class="tape-item ${tp.isBig ? (tp.isBuy ? "big" : "big-sell") : ""}">
        <span style="color:var(--text-muted);">${tp.time}</span>
        <span class="${tp.isBuy ? "text-up" : "text-down"}">${tp.price}</span>
        <span style="text-align:right;">${tp.lots}</span>
        <span style="text-align:right;color:${tp.ticks <= 5 ? "var(--avg)" : "var(--text-muted)"};">${tp.ticks}笔</span>
        <span style="text-align:right;" class="${tp.isBuy ? "text-up" : "text-down"}">${tp.tag}</span>
      </div>`).join("");
  }

  function drawIntradayCanvas() {
    const canvas = document.getElementById("intradayCanvas");
    if (!canvas) return;
    const sc = intradayScenarios[simScenarioKey];
    const frames = sc.frames;
    const curIdx = Math.min(frames.length - 1, Math.max(0, simFrameIdx));
    const curFrame = frames[curIdx];
    const { ctx, width, height } = setupCanvas(canvas, 310);
    const c = getThemeColors();

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 52, padR = 16, padT = 20, padB = 24;
    const priceH = 185;
    const volTop = padT + priceH + 14;
    const volH = height - volTop - padB;
    const plotW = width - padL - padR;

    // 价格范围对称于昨收
    const maxDev = Math.max(0.06, ...frames.map((f) => Math.abs(f.price - sc.prevClose) / sc.prevClose)) * 1.15;
    const pMax = sc.prevClose * (1 + maxDev);
    const pMin = sc.prevClose * (1 - maxDev);
    const xOf = (i) => padL + (i / (frames.length - 1)) * plotW;
    const yOf = (price) => padT + ((pMax - price) / (pMax - pMin)) * priceH;

    // 如果是集合竞价剧本，绘制 9:15-9:20 可撤单区 & 9:20-9:25 不可撤单区
    if (sc.isAuction) {
      const splitX = xOf(24);
      ctx.fillStyle = "rgba(245, 158, 11, 0.08)";
      ctx.fillRect(padL, padT, splitX - padL, priceH);
      ctx.fillStyle = "rgba(56, 189, 248, 0.08)";
      ctx.fillRect(splitX, padT, padL + plotW - splitX, priceH);

      ctx.strokeStyle = c.avgLine;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(splitX, padT);
      ctx.lineTo(splitX, height - padB);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = c.avgLine;
      ctx.font = "bold 11px sans-serif";
      ctx.fillText("9:15-9:20 可撤单(易演戏)", padL + 8, padT + 14);
      ctx.fillStyle = c.accent;
      ctx.fillText("9:20-9:25 不可撤单(真资金)", splitX + 8, padT + 14);
    }

    // 水平网格与 Y 轴价格
    ctx.font = "10px monospace";
    for (let g = 0; g <= 4; g++) {
      const ratio = g / 4;
      const y = padT + ratio * priceH;
      const val = pMax - ratio * (pMax - pMin);
      ctx.strokeStyle = g === 2 ? c.zeroLine : c.grid;
      ctx.lineWidth = g === 2 ? 1.2 : 1;
      if (g === 2) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = g < 2 ? c.up : g > 2 ? c.down : c.axisText;
      ctx.textAlign = "right";
      ctx.fillText(val.toFixed(2), padL - 6, y + 3);
    }

    // 成交量底框
    ctx.strokeStyle = c.grid;
    ctx.strokeRect(padL, volTop, plotW, volH);
    const maxVol = Math.max(...frames.map((f) => f.vol)) * 1.1;
    const barW = Math.max(3, (plotW / frames.length) * 0.65);

    for (let i = 0; i <= curIdx; i++) {
      const f = frames[i];
      const bh = (f.vol / maxVol) * (volH - 4);
      ctx.fillStyle = f.isUp ? c.up : c.down;
      ctx.fillRect(xOf(i) - barW / 2, volTop + volH - bh, barW, bh);
      // 集合竞价剧本：在量柱上方绘出“未匹配量虚柱”（红=排队买单，绿=排队卖单）
      if (sc.isAuction && (i < 22 || i > 32)) {
        const unmatchH = Math.min(volH - bh - 4, bh * (i < 22 ? 0.75 : 0.35));
        if (unmatchH > 3) {
          ctx.strokeStyle = i < 22 ? c.avgLine : c.up;
          ctx.setLineDash([2, 2]);
          ctx.strokeRect(xOf(i) - barW / 2, volTop + volH - bh - unmatchH - 2, barW, unmatchH);
          ctx.setLineDash([]);
        }
      }
    }

    // 分时白线下方填充渐变
    ctx.beginPath();
    ctx.moveTo(xOf(0), yOf(frames[0].price));
    for (let i = 1; i <= curIdx; i++) {
      ctx.lineTo(xOf(i), yOf(frames[i].price));
    }
    ctx.lineTo(xOf(curIdx), padT + priceH);
    ctx.lineTo(xOf(0), padT + priceH);
    ctx.closePath();
    ctx.fillStyle = c.priceFill;
    ctx.fill();

    // 均价黄线（非竞价模式展示）
    if (!sc.isAuction) {
      ctx.beginPath();
      for (let i = 0; i <= curIdx; i++) {
        const x = xOf(i), y = yOf(frames[i].avg);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = c.avgLine;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // 分时白线
    ctx.beginPath();
    for (let i = 0; i <= curIdx; i++) {
      const x = xOf(i), y = yOf(frames[i].price);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = c.priceLine;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 关键事件气泡标注
    sc.events.forEach((ev) => {
      if (curIdx >= ev.idx) {
        const ex = xOf(ev.idx);
        const ey = yOf(frames[ev.idx].price);
        ctx.fillStyle = ev.color;
        ctx.beginPath();
        ctx.arc(ex, ey, 4.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = "bold 10.5px sans-serif";
        const tw = ctx.measureText(ev.text).width + 12;
        const bx = Math.min(width - padR - tw, Math.max(padL + 2, ex - tw / 2));
        const by = ey > padT + 42 ? ey - 26 : ey + 12;
        ctx.fillStyle = c.labelBg;
        ctx.strokeStyle = ev.color;
        ctx.lineWidth = 1;
        drawRoundRect(ctx, bx, by, tw, 19, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#f8fafc";
        ctx.textAlign = "left";
        ctx.fillText(ev.text, bx + 6, by + 13);
      }
    });

    // 当前价脉动光点
    const cx = xOf(curIdx), cy = yOf(curFrame.price);
    ctx.fillStyle = "rgba(56,189,248,0.3)";
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c.accent;
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();

    // 底部时间轴
    ctx.fillStyle = c.axisText;
    ctx.font = "10px monospace";
    ctx.textAlign = "left";
    ctx.fillText(frames[0].time, padL, height - 6);
    ctx.textAlign = "center";
    ctx.fillText(frames[Math.floor(frames.length / 2)].time, padL + plotW / 2, height - 6);
    ctx.textAlign = "right";
    ctx.fillText(frames[frames.length - 1].time, width - padR, height - 6);

    // 同步文字指标、进度滑块、解说与五档
    document.getElementById("simName").textContent = sc.name;
    const priceEl = document.getElementById("simPrice");
    const pctEl = document.getElementById("simPct");
    priceEl.textContent = curFrame.price.toFixed(2);
    pctEl.textContent = (curFrame.pct >= 0 ? "+" : "") + curFrame.pct.toFixed(2) + "%";
    const cls = curFrame.pct >= 0 ? "text-up" : "text-down";
    priceEl.className = "ticker-price mono " + cls;
    pctEl.className = "mono " + cls;

    document.getElementById("simTime").textContent = curFrame.time;
    document.getElementById("simAvg").textContent = curFrame.avg.toFixed(2);
    const bias = (((curFrame.price - curFrame.avg) / curFrame.avg) * 100);
    const biasEl = document.getElementById("simBias");
    if (biasEl) {
      biasEl.textContent = (bias >= 0 ? "+" : "") + bias.toFixed(1) + "%";
      biasEl.className = bias > 3.5 ? "text-up" : bias < -2.0 ? "text-down" : "text-accent";
    }
    document.getElementById("simVolRatio").textContent = curFrame.volRatio.toFixed(1);
    document.getElementById("simTurnover").textContent = curFrame.turnover.toFixed(1) + "%";

    const progress = Math.round((curIdx / (frames.length - 1)) * 100);
    const scrubber = document.getElementById("simScrubber");
    if (scrubber) scrubber.value = progress;
    document.getElementById("simProgressLabel").textContent = progress + "%";

    const nar = sc.narrate(curFrame, curIdx);
    document.getElementById("simPhaseBadge").textContent = nar.badge;
    document.getElementById("simNarration").textContent = nar.text;

    renderOrderbookAndTape(curFrame, nar.obMode);
  }

  function startIntradayTimer() {
    if (timers.intraday) {
      clearInterval(timers.intraday);
      timers.intraday = null;
    }
    if (!simPlaying) return;
    const intervalMs = Math.round(320 / simSpeed);
    timers.intraday = setInterval(() => {
      const sc = intradayScenarios[simScenarioKey];
      simFrameIdx++;
      if (simFrameIdx >= sc.frames.length) {
        simFrameIdx = 0; // 循环演示便于教学观察
      }
      drawIntradayCanvas();
    }, intervalMs);
  }

  function initIntradayLab() {
    const playBtn = document.getElementById("btnPlayPause");
    const stepBtn = document.getElementById("btnStep");
    const resetBtn = document.getElementById("btnReset");
    const scrubber = document.getElementById("simScrubber");

    document.querySelectorAll("#scenarioBar .scenario-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#scenarioBar .scenario-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        simScenarioKey = btn.dataset.scenario;
        simFrameIdx = 2;
        simPlaying = true;
        playBtn.textContent = "⏸ 暂停动画";
        markLabDone("intradayLab");
        drawIntradayCanvas();
        startIntradayTimer();
      });
    });

    document.querySelectorAll("#speedControls .tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#speedControls .tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        simSpeed = Number(btn.dataset.speed) || 1;
        startIntradayTimer();
      });
    });

    playBtn.addEventListener("click", () => {
      simPlaying = !simPlaying;
      playBtn.textContent = simPlaying ? "⏸ 暂停动画" : "▶ 继续播放";
      markLabDone("intradayLab");
      startIntradayTimer();
    });

    stepBtn.addEventListener("click", () => {
      simPlaying = false;
      playBtn.textContent = "▶ 继续播放";
      startIntradayTimer();
      const sc = intradayScenarios[simScenarioKey];
      simFrameIdx = (simFrameIdx + 1) % sc.frames.length;
      drawIntradayCanvas();
    });

    resetBtn.addEventListener("click", () => {
      simFrameIdx = 0;
      simPlaying = true;
      playBtn.textContent = "⏸ 暂停动画";
      drawIntradayCanvas();
      startIntradayTimer();
    });

    scrubber.addEventListener("input", () => {
      const sc = intradayScenarios[simScenarioKey];
      simFrameIdx = Math.round((Number(scrubber.value) / 100) * (sc.frames.length - 1));
      drawIntradayCanvas();
    });

    drawIntradayCanvas();
    startIntradayTimer();
  }

  /* =====================================================================
     5. 第②段可视化 ②：六大量价关系与 K 线形态交互解码器
     ===================================================================== */
  const vpPatterns = {
    bullRise: {
      chartLabel: "量增价涨 · 均线多头排列 + 成交量温和递升",
      badge: "多头强势推进",
      badgeClass: "signal-bull",
      title: "量增价涨：最健康的趋势主升结构",
      summary: "股价稳步抬升并创阶段新高，同时底部成交量柱温和放大（1.3~2.2 倍均量），说明场外增量资金持续愿意在更高价位接力。",
      confirm: "收盘站稳 MA5/MA10 上方，阳线放量、偶发小阴线缩量。",
      metrics: "日均换手率 5%~12%（中小盘），量比 1.5~2.8。",
      risk: "若后续突然出现单日 3 倍以上天量滞涨，或放量跌破 MA10 需防范见顶。",
      highlightIdx: [10, 14],
      highlightText: "温和放量加速",
      candles: [
        [10.2, 10.5, 10.0, 10.4, 32], [10.4, 10.6, 10.2, 10.3, 28], [10.3, 10.7, 10.2, 10.6, 36],
        [10.6, 10.8, 10.4, 10.5, 30], [10.5, 10.9, 10.4, 10.8, 42], [10.8, 11.1, 10.7, 11.0, 46],
        [11.0, 11.2, 10.8, 10.9, 34], [10.9, 11.4, 10.8, 11.3, 54], [11.3, 11.7, 11.2, 11.6, 62],
        [11.6, 11.8, 11.4, 11.5, 40], [11.5, 12.2, 11.5, 12.1, 78], [12.1, 12.6, 12.0, 12.5, 86],
        [12.5, 12.9, 12.3, 12.8, 94], [12.8, 13.4, 12.7, 13.3, 105], [13.3, 13.9, 13.2, 13.8, 114]
      ]
    },
    lockRise: {
      chartLabel: "量缩价涨 · 高度控盘 / 筹码锁定加速",
      badge: "主力高度控盘",
      badgeClass: "signal-bull",
      title: "量缩价涨：筹码一致看好，惜售拉升",
      summary: "股价持续收阳上涨，但成交量反而较启动初期缩小，说明场内持股者高度一致不愿卖出，主力仅需较少资金即可推高股价。",
      confirm: "前期曾有明显的放量建仓/突破过程，随后进入缩量加速通道。",
      metrics: "换手率逐步降至 3%~6%，收盘几乎贴近最高价。",
      risk: "缩量加速末端一旦突然“放巨量分歧”（换手突增 3 倍），极易由一致转为暴跌分歧。",
      highlightIdx: [9, 14],
      highlightText: "缩量锁筹推进",
      candles: [
        [12.0, 12.8, 11.9, 12.7, 110], [12.7, 13.4, 12.6, 13.3, 118], [13.3, 13.6, 13.0, 13.2, 72],
        [13.2, 13.9, 13.1, 13.8, 86], [13.8, 14.3, 13.7, 14.2, 74], [14.2, 14.7, 14.1, 14.6, 65],
        [14.6, 15.1, 14.5, 15.0, 58], [15.0, 15.5, 14.9, 15.4, 52], [15.4, 15.9, 15.3, 15.8, 48],
        [15.8, 16.4, 15.7, 16.3, 45], [16.3, 16.9, 16.2, 16.8, 41], [16.8, 17.5, 16.7, 17.4, 38],
        [17.4, 18.0, 17.3, 17.9, 36], [17.9, 18.6, 17.8, 18.5, 34], [18.5, 19.2, 18.4, 19.1, 32]
      ]
    },
    stagTop: {
      chartLabel: "高位放量滞涨 · 天量长上影 / 见顶预警",
      badge: "强烈见顶预警",
      badgeClass: "signal-warn",
      title: "放量滞涨：天量换手却涨不动，主力派发信号",
      summary: "股价经历连续大涨后，高位连续放出近几个月最大成交量，但 K 线留下长上影线或高位阴十字星，说明上方抛压无穷大。",
      confirm: "处于阶段涨幅 > 40% 高位 + 换手率飙升 > 20% + 次日无法反包高点。",
      metrics: "单日成交量达 5 日均量 2.5 倍以上，实体极短。",
      risk: "切忌幻想“空中加油”，一旦次日低开跌破天量 K 线最低价，必须果断止盈/止损。",
      highlightIdx: [11, 14],
      highlightText: "天量长上影滞涨",
      candles: [
        [14.0, 14.6, 13.9, 14.5, 45], [14.5, 15.3, 14.4, 15.2, 56], [15.2, 16.1, 15.1, 16.0, 62],
        [16.0, 16.9, 15.9, 16.8, 68], [16.8, 17.8, 16.7, 17.7, 74], [17.7, 18.6, 17.5, 18.5, 80],
        [18.5, 19.6, 18.4, 19.5, 88], [19.5, 20.6, 19.3, 20.4, 96], [20.4, 21.5, 20.2, 21.2, 108],
        [21.2, 22.1, 20.9, 21.6, 126], [21.6, 22.8, 21.3, 21.8, 158], [21.8, 23.4, 21.5, 21.7, 185],
        [21.7, 22.9, 21.1, 21.3, 172], [21.2, 21.8, 20.1, 20.3, 144], [20.2, 20.6, 19.1, 19.3, 132]
      ]
    },
    shrinkPull: {
      chartLabel: "缩量回踩均线 · 良性洗盘二次上车点",
      badge: "经典回踩观察",
      badgeClass: "signal-bull",
      title: "缩量回调：浮筹洗净，均线支撑重拾升势",
      summary: "放量突破拉出主升波段后，连续 3~5 天缩量回踩 MA10/MA20 均线，成交量萎缩至前高量的 40% 以下，随后放量阳线反包。",
      confirm: "回调不破前一波突破大阳线起点，且量能呈明显“芝麻点”萎缩。",
      metrics: "回调期换手率砍半，MA20 仍保持向上斜率。",
      risk: "如果回调过程反而不断放量收大阴线，说明不是洗盘而是出货，立即放弃低吸。",
      highlightIdx: [8, 12],
      highlightText: "缩量回踩MA10企稳",
      candles: [
        [15.0, 15.4, 14.9, 15.3, 42], [15.3, 16.2, 15.2, 16.1, 88], [16.1, 17.1, 16.0, 17.0, 104],
        [17.0, 17.9, 16.9, 17.8, 118], [17.8, 18.6, 17.6, 18.4, 112], [18.4, 18.7, 17.9, 18.0, 74],
        [18.0, 18.2, 17.4, 17.5, 52], [17.5, 17.7, 17.0, 17.1, 41], [17.1, 17.3, 16.7, 16.9, 33],
        [16.9, 17.1, 16.6, 16.8, 28], [16.8, 17.2, 16.6, 17.1, 36], [17.1, 18.0, 17.0, 17.9, 86],
        [17.9, 18.8, 17.8, 18.7, 108], [18.7, 19.4, 18.5, 19.3, 115], [19.3, 20.1, 19.1, 19.9, 122]
      ]
    },
    breakDown: {
      chartLabel: "放量跌破平台 · 资金决绝出逃止损信号",
      badge: "空头破位风控",
      badgeClass: "signal-bear",
      title: "放量破位：有效击穿箱体与 20 日生命线",
      summary: "高位震荡箱体突然出现放量中大阴线，一举击穿 MA10 与 MA20 支撑位，说明大资金不计成本兑现离场。",
      confirm: "收盘价有效低于箱体下沿 > 3%，且成交量较震荡期显著放大。",
      metrics: "绿柱放大，均线由走平转为死叉向下发散。",
      risk: "严禁在放量破位首日盲目“抄底摊薄成本”，反抽均线不过仍是减仓位。",
      highlightIdx: [9, 12],
      highlightText: "放量巨阴破位",
      candles: [
        [22.0, 22.6, 21.8, 22.4, 58], [22.4, 22.8, 22.0, 22.2, 54], [22.2, 22.9, 22.1, 22.7, 60],
        [22.7, 23.0, 22.2, 22.3, 56], [22.3, 22.7, 21.9, 22.1, 52], [22.1, 22.6, 21.9, 22.5, 55],
        [22.5, 22.7, 21.8, 22.0, 62], [22.0, 22.3, 21.6, 21.8, 66], [21.8, 22.1, 21.5, 21.7, 68],
        [21.6, 21.7, 20.1, 20.2, 138], [20.2, 20.6, 19.3, 19.5, 124], [19.5, 20.3, 19.4, 20.1, 76],
        [20.1, 20.2, 18.8, 19.0, 118], [19.0, 19.2, 18.2, 18.4, 102], [18.4, 18.7, 17.7, 17.9, 96]
      ]
    },
    bottomDry: {
      chartLabel: "地量地价 · 漫长下跌后抛压枯竭筑底",
      badge: "底部右侧观察",
      badgeClass: "signal-warn",
      title: "地量地价：无人愿卖，静待第一根放量阳线",
      summary: "经历深度下跌后，股价波动极小、成交量萎缩至前期峰值的 15%~25%（极致地量），说明套牢盘已彻底躺平不再割肉。",
      confirm: "地量只是底部必要条件，必须等待右侧出现“放量突破均线阳线”确认主力回流。",
      metrics: "换手率长期低于 1%~1.5%，小实体十字星密集排列。",
      risk: "地量之后仍可能阴跌磨底很久，切忌过早重仓死等，应等放量启动信号。",
      highlightIdx: [6, 11],
      highlightText: "极致地量抛压枯竭",
      candles: [
        [16.0, 16.1, 15.1, 15.2, 92], [15.2, 15.3, 14.4, 14.5, 78], [14.5, 14.7, 13.9, 14.0, 64],
        [14.0, 14.2, 13.5, 13.6, 50], [13.6, 13.8, 13.2, 13.3, 38], [13.3, 13.5, 13.0, 13.1, 26],
        [13.1, 13.3, 12.9, 13.0, 18], [13.0, 13.2, 12.8, 13.1, 15], [13.1, 13.2, 12.9, 13.0, 14],
        [13.0, 13.2, 12.9, 13.1, 16], [13.1, 13.3, 13.0, 13.2, 19], [13.2, 13.4, 13.1, 13.3, 24],
        [13.3, 14.1, 13.2, 14.0, 72], [14.0, 14.6, 13.9, 14.5, 86], [14.5, 15.0, 14.3, 14.9, 94]
      ]
    }
  };

  let currentVpKey = "bullRise";
  let vpHoverIdx = -1;
  let vpGeometry = null;

  function calcMA(candles, period) {
    return candles.map((_, idx) => {
      const start = Math.max(0, idx - period + 1);
      let sum = 0;
      for (let i = start; i <= idx; i++) sum += candles[i][3];
      return sum / (idx - start + 1);
    });
  }

  function drawVpCanvas() {
    const canvas = document.getElementById("vpCanvas");
    if (!canvas) return;
    const pat = vpPatterns[currentVpKey];
    const candles = pat.candles;
    const { ctx, width, height } = setupCanvas(canvas, 300);
    const c = getThemeColors();

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 48, padR = 16, padT = 20, padB = 22;
    const kH = 180;
    const volTop = padT + kH + 14;
    const volH = height - volTop - padB;
    const plotW = width - padL - padR;

    const allHigh = Math.max(...candles.map((d) => d[1]));
    const allLow = Math.min(...candles.map((d) => d[2]));
    const margin = (allHigh - allLow) * 0.12 || 0.5;
    const yMax = allHigh + margin;
    const yMin = allLow - margin;
    const maxVol = Math.max(...candles.map((d) => d[4])) * 1.15;

    const stepW = plotW / candles.length;
    const candleW = Math.max(8, Math.min(20, stepW * 0.56));
    const xOf = (i) => padL + stepW * (i + 0.5);
    const yOf = (val) => padT + ((yMax - val) / (yMax - yMin)) * kH;

    vpGeometry = { padL, padR, padT, kH, plotW, stepW, candles };

    // 水平网格
    ctx.font = "10px monospace";
    for (let g = 0; g <= 4; g++) {
      const y = padT + (g / 4) * kH;
      const v = yMax - (g / 4) * (yMax - yMin);
      ctx.strokeStyle = c.grid;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillStyle = c.axisText;
      ctx.textAlign = "right";
      ctx.fillText(v.toFixed(1), padL - 6, y + 3);
    }

    // 高亮形态区域框
    const [hStart, hEnd] = pat.highlightIdx;
    const hx1 = xOf(hStart) - stepW * 0.45;
    const hx2 = xOf(hEnd) + stepW * 0.45;
    ctx.fillStyle = "rgba(56, 189, 248, 0.08)";
    ctx.fillRect(hx1, padT, hx2 - hx1, height - padT - padB);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(hx1, padT, hx2 - hx1, kH);
    ctx.setLineDash([]);
    ctx.fillStyle = c.accent;
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(pat.highlightText, (hx1 + hx2) / 2, padT + 14);

    // K 线与成交量柱
    candles.forEach((d, i) => {
      const [open, high, low, close, vol] = d;
      const isUp = close >= open;
      const col = isUp ? c.up : c.down;
      const x = xOf(i);

      // 影线
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, yOf(high));
      ctx.lineTo(x, yOf(low));
      ctx.stroke();

      // 实体
      const top = yOf(Math.max(open, close));
      const bot = yOf(Math.min(open, close));
      const bodyH = Math.max(2.5, bot - top);
      ctx.fillStyle = col;
      ctx.fillRect(x - candleW / 2, top, candleW, bodyH);

      // 成交量柱
      const vh = (vol / maxVol) * (volH - 4);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(x - candleW / 2, volTop + volH - vh, candleW, vh);
      ctx.globalAlpha = 1;
    });

    // MA5 / MA10 / MA20 均线
    [
      { ma: calcMA(candles, 5), color: "#f59e0b" },
      { ma: calcMA(candles, 10), color: "#38bdf8" },
      { ma: calcMA(candles, 20), color: "#a855f7" }
    ].forEach(({ ma, color }) => {
      ctx.beginPath();
      ma.forEach((v, i) => {
        const x = xOf(i), y = yOf(v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    });

    // 悬停十字光标
    if (vpHoverIdx >= 0 && vpHoverIdx < candles.length) {
      const hx = xOf(vpHoverIdx);
      const hy = yOf(candles[vpHoverIdx][3]);
      ctx.strokeStyle = c.accent;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, height - padB);
      ctx.moveTo(padL, hy);
      ctx.lineTo(width - padR, hy);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 底部 X 轴
    ctx.fillStyle = c.axisText;
    ctx.font = "10px monospace";
    ctx.textAlign = "center";
    [0, 4, 9, 14].forEach((idx) => {
      ctx.fillText(`第${idx + 1}日`, xOf(idx), height - 6);
    });

    // 更新右侧详情卡
    document.getElementById("vpChartLabel").textContent = pat.chartLabel;
    const badgeEl = document.getElementById("vpBadge");
    badgeEl.textContent = pat.badge;
    badgeEl.className = "signal-badge " + pat.badgeClass;
    document.getElementById("vpTitle").textContent = pat.title;
    document.getElementById("vpSummary").textContent = pat.summary;
    document.getElementById("vpConfirm").textContent = pat.confirm;
    document.getElementById("vpMetrics").textContent = pat.metrics;
    document.getElementById("vpRisk").textContent = pat.risk;
  }

  function initVpDecoder() {
    const canvas = document.getElementById("vpCanvas");
    const tooltip = document.getElementById("vpTooltip");

    document.querySelectorAll("#vpTabs button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#vpTabs button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentVpKey = btn.dataset.vp;
        vpHoverIdx = -1;
        tooltip.style.display = "none";
        markLabDone("vpDecoder");
        drawVpCanvas();
      });
    });

    function handleMove(clientX, clientY) {
      if (!vpGeometry) return;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const idx = Math.floor((x - vpGeometry.padL) / vpGeometry.stepW);
      if (idx < 0 || idx >= vpGeometry.candles.length) {
        vpHoverIdx = -1;
        tooltip.style.display = "none";
        drawVpCanvas();
        return;
      }
      vpHoverIdx = idx;
      drawVpCanvas();

      const [o, h, l, cl, v] = vpGeometry.candles[idx];
      const prevCl = idx > 0 ? vpGeometry.candles[idx - 1][3] : o;
      const chg = (((cl - prevCl) / prevCl) * 100).toFixed(2);
      const cls = Number(chg) >= 0 ? "text-up" : "text-down";
      tooltip.innerHTML = `
        <div style="font-weight:700;margin-bottom:3px;">第 ${idx + 1} 交易日 <span class="${cls}">${Number(chg) >= 0 ? "+" : ""}${chg}%</span></div>
        <div>开 ${o.toFixed(2)} &nbsp; 收 ${cl.toFixed(2)}</div>
        <div>高 ${h.toFixed(2)} &nbsp; 低 ${l.toFixed(2)}</div>
        <div>量能 ${v} 万手 · 换手 ${(v * 0.14).toFixed(1)}%</div>`;
      tooltip.style.display = "block";
      const leftPos = Math.min(rect.width - 175, Math.max(8, x + 14));
      tooltip.style.left = leftPos + "px";
      tooltip.style.top = Math.max(8, clientY - rect.top - 50) + "px";
    }

    canvas.addEventListener("mousemove", (e) => handleMove(e.clientX, e.clientY));
    canvas.addEventListener("click", (e) => handleMove(e.clientX, e.clientY));
    canvas.addEventListener("mouseleave", () => {
      vpHoverIdx = -1;
      tooltip.style.display = "none";
      drawVpCanvas();
    });

    drawVpCanvas();
  }

  /* =====================================================================
     5B. 职业交易员盘中量化计算器 + 多周期共振工作台
     ===================================================================== */
  function initProCalculators() {
    // 工具 1：早盘全天成交额预估与竞价爆量诊断
    const prevEl = document.getElementById("calcPrevAmt");
    const slotEl = document.getElementById("calcTimeSlot");
    const curEl = document.getElementById("calcCurAmt");
    if (prevEl && slotEl && curEl) {
      const multMap = { auction: null, m5: 22, m15: 8.5, m30: 3.8, noon: 1.8 };
      function updateVolCalc() {
        const prev = Number(prevEl.value);
        const cur = Number(curEl.value);
        const slot = slotEl.value;
        document.getElementById("calcPrevAmtVal").textContent = prev.toFixed(1) + " 亿";
        document.getElementById("calcCurAmtVal").textContent = cur.toFixed(1) + " 亿";

        const estEl = document.getElementById("calcEstTotal");
        const multEl = document.getElementById("calcVolMult");
        const verdEl = document.getElementById("calcVolVerdict");

        if (slot === "auction") {
          const ratio = (cur / prev) * 100;
          estEl.textContent = `竞价爆量比 ${ratio.toFixed(1)}%`;
          if (ratio >= 20) {
            multEl.textContent = "超级爆量（≥20%）";
            multEl.className = "mono text-up";
            verdEl.innerHTML = `<strong class="text-up">🔥 极端强共识 / 警惕一致兑现：</strong>竞价即消耗昨日 ${ratio.toFixed(1)}% 成交额！若处于低位首板/二板属于超强抢筹；若已在连涨高位（如连板末期）则要防范开盘瞬间兑现砸盘。`;
          } else if (ratio >= 10) {
            multEl.textContent = "达标爆量（10%~20%）";
            multEl.className = "mono text-up";
            verdEl.innerHTML = `<strong class="text-up">✅ 职业标准强预期爆量：</strong>资金承接力充足（类似 2024 年深圳华强弱转强节点），开盘回踩分时均价黄线不破即可重点观察承接。`;
          } else if (ratio >= 4) {
            multEl.textContent = "温和活跃（4%~10%）";
            multEl.className = "mono text-accent";
            verdEl.innerHTML = `<strong class="text-accent">📊 正常偏强换手：</strong>资金有一定关注度但尚未形成绝对抢筹，需等待 9:30-9:45 首 15 分钟观察板块助攻与放量持续性。`;
          } else {
            multEl.textContent = "竞价偏弱（<4%）";
            multEl.className = "mono text-down";
            verdEl.innerHTML = `<strong class="text-down">⚠️ 量能不足 / 资金观望：</strong>若无量高开极易冲高回落；切忌仅凭高开幅度追高。`;
          }
        } else {
          const est = cur * multMap[slot];
          const mult = est / prev;
          estEl.textContent = `${est.toFixed(1)} 亿元`;
          if (mult >= 2.2) {
            multEl.textContent = `${mult.toFixed(2)} 倍（巨量激增）`;
            multEl.className = "mono text-up";
            verdEl.innerHTML = `<strong class="text-up">🚀 巨量爆发（≥2.2倍）：</strong>全天大概率成倍放量。低位突破为强主力进场（倍量柱）；连涨高位则需高度警惕“天量滞涨”（如 2024.10.9 东方财富 900 亿天量分歧）。`;
          } else if (mult >= 1.3) {
            multEl.textContent = `${mult.toFixed(2)} 倍（温和放量）`;
            multEl.className = "mono text-up";
            verdEl.innerHTML = `<strong class="text-up">✅ 最健康的增量推进区间：</strong>1.3~2.2 倍温和放量说明增量资金持续稳健接力，最适合趋势中军沿均线阶梯走强。`;
          } else if (mult >= 0.8) {
            multEl.textContent = `${mult.toFixed(2)} 倍（平量震荡）`;
            multEl.className = "mono text-accent";
            verdEl.innerHTML = `<strong class="text-accent">⚖️ 存量博弈：</strong>量能与昨日基本持平，适合看回踩均线支撑，缺乏强突破动能时不宜盲目追高。`;
          } else {
            multEl.textContent = `${mult.toFixed(2)} 倍（明显缩量）`;
            multEl.className = "mono text-down";
            verdEl.innerHTML = `<strong class="text-down">📉 明显缩量：</strong>若股价回踩均线且缩量（良性洗盘）可观察止跌；若股价上涨但明显缩量背离，则防范脉冲回落。`;
          }
        }
      }
      [prevEl, slotEl, curEl].forEach((el) => el.addEventListener("input", updateVolCalc));
      slotEl.addEventListener("change", updateVolCalc);
      updateVolCalc();
    }

    // 工具 2：换手率与死亡换手诊断仪
    const posEl = document.getElementById("calcTurnPos");
    const rateEl = document.getElementById("calcTurnRate");
    const ktypeEl = document.getElementById("calcKlineType");
    if (posEl && rateEl && ktypeEl) {
      function updateTurnCalc() {
        const pos = posEl.value;
        const rate = Number(rateEl.value);
        const ktype = ktypeEl.value;
        document.getElementById("calcTurnRateVal").textContent = rate.toFixed(1) + "%";
        const badge = document.getElementById("calcTurnBadge");
        const verd = document.getElementById("calcTurnVerdict");

        if (pos === "high" && (rate >= 25 || ktype !== "solid")) {
          if (rate >= 30 || ktype === "bigBear") {
            badge.textContent = "🚨 死亡换手 / 派发见顶红灯";
            badge.className = "signal-badge signal-bear";
            verd.innerHTML = `<strong class="text-down">极高风险（参考 2024.7.31 大众交通 33.22% 换手）：</strong>高位筹码彻底松动、主力向追高散户集中派发。职业选手此时铁血止盈/减仓，绝不因“盘中反抽”心存侥幸。`;
          } else {
            badge.textContent = "⚠️ 高位天量滞涨警戒";
            badge.className = "signal-badge signal-warn";
            verd.innerHTML = `<strong class="text-avg">高度警惕（参考 2024.10.9 东方财富 25.92% 换手）：</strong>高位高换手配合上影滞涨说明分歧剧烈，若次日无法放量反包或跌破分时均价线，果断离场。`;
          }
        } else if (pos === "low" && rate >= 5 && rate <= 18 && ktype === "solid") {
          badge.textContent = "✅ 黄金低位充分换手";
          badge.className = "signal-badge signal-bull";
          verd.innerHTML = `<strong class="text-up">理想启动结构：</strong>低位突破配合 5%~18% 换手且光头实体收阳，说明主力吃掉上方套牢盘，筹码结构健康，后续关注缩量回踩支撑。`;
        } else if (pos === "mid" && rate >= 10 && rate <= 24 && ktype === "solid") {
          badge.textContent = "🔥 主升健康换手接力";
          badge.className = "signal-badge signal-bull";
          verd.innerHTML = `<strong class="text-up">良性接力换手：</strong>中继期 10%~24% 换手把获利浮筹洗出、抬高市场平均持仓成本，走势通常比“一字无量板”更走得远。`;
        } else if (rate < 4) {
          badge.textContent = "🧊 极度缩量 / 惜售或无人问津";
          badge.className = "signal-badge signal-warn";
          verd.innerHTML = `<strong class="text-accent">两极分化判断：</strong>若是一字涨停缩量属于筹码高度锁仓；若是低位横盘阴跌换手 < 3% 则说明缺乏主力关注，需等放量倍量阳线再介入。`;
        } else {
          badge.textContent = "⚖️ 中性分歧 · 观察次日验证";
          badge.className = "signal-badge signal-warn";
          verd.innerHTML = `当前位置与换手率存在一定多空分歧。职业应对方式：以<strong>当日放量 K 线最低价</strong>作为防守底线，不破观察，有效跌破坚决止损。`;
        }
      }
      [posEl, rateEl, ktypeEl].forEach((el) => {
        el.addEventListener("input", updateTurnCalc);
        el.addEventListener("change", updateTurnCalc);
      });
      updateTurnCalc();
    }
  }

  // 多周期共振联动作战图
  let currentMtfMode = "sync";

  function drawMiniChart(canvasId, series, maSeries, markers, isBearOverlay) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const { ctx, width, height } = setupCanvas(canvas, 190);
    const c = getThemeColors();
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 14, padR = 14, padT = 18, padB = 18;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const allV = [...series, ...maSeries];
    const maxV = Math.max(...allV) * 1.04;
    const minV = Math.min(...allV) * 0.96;
    const xOf = (i) => padL + (i / (series.length - 1)) * plotW;
    const yOf = (v) => padT + ((maxV - v) / (maxV - minV || 1)) * plotH;

    // 网格
    for (let g = 0; g <= 3; g++) {
      const y = padT + (g / 3) * plotH;
      ctx.strokeStyle = c.grid;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(width - padR, y); ctx.stroke();
    }

    // 均线/趋势线
    ctx.beginPath();
    maSeries.forEach((v, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(v)) : ctx.lineTo(xOf(i), yOf(v))));
    ctx.strokeStyle = isBearOverlay ? c.down : c.avgLine;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 价格主线
    ctx.beginPath();
    series.forEach((v, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(v)) : ctx.lineTo(xOf(i), yOf(v))));
    ctx.strokeStyle = c.priceLine;
    ctx.lineWidth = 2.3;
    ctx.stroke();

    // 关键标注
    markers.forEach((mk) => {
      const mx = xOf(mk.i), my = yOf(series[mk.i]);
      ctx.fillStyle = mk.col;
      ctx.beginPath(); ctx.arc(mx, my, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.font = "bold 10px sans-serif";
      const tw = ctx.measureText(mk.txt).width + 10;
      const bx = Math.min(width - padR - tw, Math.max(padL, mx - tw / 2));
      const by = my > padT + 30 ? my - 23 : my + 10;
      ctx.fillStyle = c.labelBg;
      ctx.strokeStyle = mk.col;
      drawRoundRect(ctx, bx, by, tw, 17, 4);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#f8fafc";
      ctx.textAlign = "left";
      ctx.fillText(mk.txt, bx + 5, by + 11.5);
    });
  }

  function drawMtfPanels() {
    if (currentMtfMode === "sync") {
      document.getElementById("mtfTag1").textContent = "多头排列·回踩MA10";
      document.getElementById("mtfDesc1").textContent = "日线 MA10/MA20 向上发散，连续 3 日缩量回踩均线支撑不破，大格局处于多头占优区间。";
      document.getElementById("mtfTag2").textContent = "60分放量破下降线";
      document.getElementById("mtfDesc2").textContent = "60 分钟图完成小双底结构，带量阳线突破短期下降压力线，波段调整结束。";
      document.getElementById("mtfTag3").textContent = "分时回踩黄线买点";
      document.getElementById("mtfDesc3").textContent = "当日早盘放量站上均价黄线，回踩黄线缩量止跌 + 逐笔少笔大单扫货，精确入场！";
      document.getElementById("mtfVerdictBadge").textContent = "✅ 三周期共振";
      document.getElementById("mtfVerdictText").textContent = "日线定趋势(多头) + 60分钟定拐点(破下降线) + 5分钟/分时定扳机(回踩黄线)：三个周期方向完全一致，止损空间极小（跌破日线MA10即走），盈亏比可达 3:1 以上！";

      drawMiniChart("mtfDayCanvas", [10, 10.6, 11.4, 12.5, 13.4, 13.0, 12.6, 12.4, 13.1, 14.0], [9.8, 10.2, 10.7, 11.3, 11.9, 12.1, 12.2, 12.3, 12.6, 13.0], [{ i: 7, txt: "缩量踩MA10", col: "#38bdf8" }], false);
      drawMiniChart("mtf60Canvas", [13.4, 13.1, 12.8, 12.5, 12.7, 12.4, 12.6, 12.9, 13.3, 13.7], [13.5, 13.3, 13.1, 12.9, 12.8, 12.7, 12.65, 12.7, 12.8, 12.9], [{ i: 7, txt: "放量拐点", col: "#ef4444" }], false);
      drawMiniChart("mtf5Canvas", [12.5, 12.7, 12.9, 12.75, 12.8, 13.1, 13.3, 13.5, 13.6, 13.8], [12.5, 12.6, 12.7, 12.72, 12.75, 12.85, 12.95, 13.1, 13.2, 13.3], [{ i: 4, txt: "精确买点", col: "#ef4444" }], false);
    } else {
      document.getElementById("mtfTag1").textContent = "空头趋势·跌破MA20";
      document.getElementById("mtfDesc1").textContent = "日线重心持续下移、MA20 向下压制，上方套牢盘密布，每一次盘中反抽都是解套抛压。";
      document.getElementById("mtfTag2").textContent = "60分弱反抽受阻";
      document.getElementById("mtfDesc2").textContent = "60 分钟反弹逼近下跌均线压力位且量能递减，属于典型的下跌中继反抽。";
      document.getElementById("mtfTag3").textContent = "分时急拉诱多陷阱";
      document.getElementById("mtfDesc3").textContent = "只看分时以为“放量突破大涨”，冲进去刚好撞上日线与 60 分钟双重压力天花板被套！";
      document.getElementById("mtfVerdictBadge").textContent = "❌ 逆大周期陷阱";
      document.getElementById("mtfVerdictText").textContent = "散户 70% 的亏损都源于“只盯着 5 分钟/分时猛拉就追高，完全忽略日线正处于空头下跌通道”。记住：小周期永远服从大周期！";

      drawMiniChart("mtfDayCanvas", [16.0, 15.4, 14.8, 14.2, 14.5, 13.6, 13.0, 12.6, 13.1, 12.2], [16.2, 15.8, 15.4, 15.0, 14.7, 14.3, 13.9, 13.6, 13.4, 13.1], [{ i: 8, txt: "撞MA20反压!", col: "#10b981" }], true);
      drawMiniChart("mtf60Canvas", [14.0, 13.5, 13.2, 12.8, 12.6, 12.8, 13.1, 13.2, 12.7, 12.3], [14.2, 13.9, 13.7, 13.5, 13.3, 13.2, 13.2, 13.15, 13.0, 12.9], [{ i: 7, txt: "反抽压力位", col: "#f59e0b" }], true);
      drawMiniChart("mtf5Canvas", [12.6, 12.7, 12.95, 13.25, 13.1, 12.8, 12.65, 12.45, 12.3, 12.2], [12.6, 12.65, 12.78, 12.92, 12.94, 12.9, 12.82, 12.72, 12.6, 12.5], [{ i: 3, txt: "散户追高被埋!", col: "#10b981" }], false);
    }
  }

  function initMtfLab() {
    const vpPanel = document.getElementById("vpModePanel");
    const mtfPanel = document.getElementById("mtfModePanel");
    document.querySelectorAll("#vpModeTabs .tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#vpModeTabs .tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const mode = btn.dataset.vpmode;
        if (mode === "mtf") {
          vpPanel.style.display = "none";
          mtfPanel.style.display = "block";
          markLabDone("vpDecoder");
          drawMtfPanels();
        } else {
          vpPanel.style.display = "block";
          mtfPanel.style.display = "none";
          drawVpCanvas();
        }
      });
    });

    document.querySelectorAll("#mtfScenarioTabs .tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#mtfScenarioTabs .tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentMtfMode = btn.dataset.mtf;
        drawMtfPanels();
      });
    });
  }

  /* =====================================================================
     6. 第③段互动仪表盘：大盘黄白线格局与市场情绪温度模拟器
     ===================================================================== */
  const marketPresets = {
    bull: {
      title: "普涨主升浪：黄白线同步上扬、黄线略占优",
      turnover: "1.68 万亿",
      upDown: "4320 涨 / 890 跌",
      upDownClass: "text-up",
      limitStats: "108 板 · 炸板 16%",
      height: "6 连板",
      temp: 86,
      tempLabel: "86° · 活跃主升",
      tempClass: "text-up",
      strategy: "增量资金充沛、容错率极高。核心策略是拥抱最强主线核心（龙头或趋势中军），顺势持有；若次日情绪逼近 95° 普涨高潮则警惕短线一致性兑现。",
      white: [0.0, 0.3, 0.6, 0.9, 1.1, 1.3, 1.5, 1.8, 2.0, 2.2],
      yellow: [0.1, 0.5, 1.0, 1.4, 1.7, 2.1, 2.4, 2.7, 3.0, 3.2],
      dist: [
        { lbl: "跌停", cnt: 3, col: "#10b981" },
        { lbl: "<-5%", cnt: 45, col: "#10b981" },
        { lbl: "-5~0%", cnt: 842, col: "#34d399" },
        { lbl: "0~+5%", cnt: 3410, col: "#f87171" },
        { lbl: ">+5%", cnt: 802, col: "#ef4444" },
        { lbl: "涨停", cnt: 108, col: "#dc2626" }
      ]
    },
    theme: {
      title: "指数搭台题材唱戏：白线横盘微涨，黄线强势领跑",
      turnover: "1.22 万亿",
      upDown: "3560 涨 / 1620 跌",
      upDownClass: "text-up",
      limitStats: "76 板 · 炸板 24%",
      height: "5 连板",
      temp: 68,
      tempLabel: "68° · 结构赚钱",
      tempClass: "text-avg",
      strategy: "最适合做题材与波段的温和环境。大盘权重不拖后腿，中小盘轮动活跃。切忌无脑追高后排杂毛，聚焦当日涨停家数最多的 1~2 条主线。",
      white: [0.0, 0.1, 0.2, 0.1, 0.2, 0.3, 0.2, 0.3, 0.4, 0.3],
      yellow: [0.2, 0.6, 0.9, 1.2, 1.1, 1.5, 1.8, 1.9, 2.2, 2.3],
      dist: [
        { lbl: "跌停", cnt: 8, col: "#10b981" },
        { lbl: "<-5%", cnt: 112, col: "#10b981" },
        { lbl: "-5~0%", cnt: 1500, col: "#34d399" },
        { lbl: "0~+5%", cnt: 3020, col: "#f87171" },
        { lbl: ">+5%", cnt: 464, col: "#ef4444" },
        { lbl: "涨停", cnt: 76, col: "#dc2626" }
      ]
    },
    split: {
      title: "权重护盘·黄白严重劈叉：赚指数却亏钱！",
      turnover: "0.86 万亿",
      upDown: "1180 涨 / 3980 跌",
      upDownClass: "text-down",
      limitStats: "28 板 · 炸板 44%",
      height: "3 连板",
      temp: 32,
      tempLabel: "32° · 分化抽血",
      tempClass: "text-down",
      strategy: "⚠️ 高危陷阱格局！银行、能源等权重拉红指数制造“牛市错觉”，但中小盘黄线大幅跳水、炸板率高达 44%。此时应严控仓位，切忌看到大盘红盘就冲动追涨题材。",
      white: [0.0, 0.2, 0.4, 0.6, 0.7, 0.9, 0.8, 1.0, 1.1, 0.9],
      yellow: [-0.1, -0.4, -0.7, -1.0, -1.3, -1.5, -1.8, -1.7, -2.0, -2.1],
      dist: [
        { lbl: "跌停", cnt: 36, col: "#10b981" },
        { lbl: "<-5%", cnt: 640, col: "#10b981" },
        { lbl: "-5~0%", cnt: 3304, col: "#34d399" },
        { lbl: "0~+5%", cnt: 1060, col: "#f87171" },
        { lbl: ">+5%", cnt: 92, col: "#ef4444" },
        { lbl: "涨停", cnt: 28, col: "#dc2626" }
      ]
    },
    freeze: {
      title: "情绪退潮冰点：黄白双杀、跌停潮与核按钮",
      turnover: "0.71 万亿",
      upDown: "480 涨 / 4760 跌",
      upDownClass: "text-down",
      limitStats: "14 板 · 炸板 56%",
      height: "2 连板",
      temp: 12,
      tempLabel: "12° · 极度冰点",
      tempClass: "text-down",
      strategy: "🛡️ 绝对防守期！市场高位连板集体补跌，任何接力都极易次日核按钮。首要任务是管住手、保留本金，耐心观察是否有新题材在冰点末期逆势扛旗走出共振。",
      white: [-0.2, -0.5, -0.8, -1.1, -1.4, -1.6, -1.9, -2.1, -2.3, -2.4],
      yellow: [-0.4, -1.0, -1.6, -2.2, -2.8, -3.2, -3.6, -3.9, -4.1, -4.3],
      dist: [
        { lbl: "跌停", cnt: 118, col: "#059669" },
        { lbl: "<-5%", cnt: 1420, col: "#10b981" },
        { lbl: "-5~0%", cnt: 3222, col: "#34d399" },
        { lbl: "0~+5%", cnt: 432, col: "#f87171" },
        { lbl: ">+5%", cnt: 34, col: "#ef4444" },
        { lbl: "涨停", cnt: 14, col: "#dc2626" }
      ]
    }
  };

  let currentMarketKey = "bull";

  function drawBreadthDashboard() {
    const m = marketPresets[currentMarketKey];
    const canvas = document.getElementById("breadthCanvas");
    if (!canvas) return;
    const { ctx, width, height } = setupCanvas(canvas, 235);
    const c = getThemeColors();

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 46, padR = 16, padT = 18, padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const maxAbs = Math.max(2.5, ...m.white.map(Math.abs), ...m.yellow.map(Math.abs)) * 1.15;
    const xOf = (i) => padL + (i / (m.white.length - 1)) * plotW;
    const yOf = (pct) => padT + ((maxAbs - pct) / (2 * maxAbs)) * plotH;

    // 网格与 0% 虚线
    ctx.font = "10px monospace";
    [-1, -0.5, 0, 0.5, 1].forEach((f) => {
      const val = f * maxAbs;
      const y = yOf(val);
      ctx.strokeStyle = f === 0 ? c.zeroLine : c.grid;
      if (f === 0) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = f > 0 ? c.up : f < 0 ? c.down : c.axisText;
      ctx.textAlign = "right";
      ctx.fillText((val >= 0 ? "+" : "") + val.toFixed(1) + "%", padL - 6, y + 3);
    });

    // 黄白线剪刀差阴影填充
    ctx.beginPath();
    m.white.forEach((v, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(v)) : ctx.lineTo(xOf(i), yOf(v))));
    for (let i = m.yellow.length - 1; i >= 0; i--) {
      ctx.lineTo(xOf(i), yOf(m.yellow[i]));
    }
    ctx.closePath();
    const lastDiff = m.yellow[m.yellow.length - 1] - m.white[m.white.length - 1];
    ctx.fillStyle = lastDiff >= 0 ? "rgba(239, 68, 68, 0.12)" : "rgba(16, 185, 129, 0.14)";
    ctx.fill();

    // 白线（权重）
    ctx.beginPath();
    m.white.forEach((v, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(v)) : ctx.lineTo(xOf(i), yOf(v))));
    ctx.strokeStyle = c.priceLine;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 黄线（中小盘）
    ctx.beginPath();
    m.yellow.forEach((v, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(v)) : ctx.lineTo(xOf(i), yOf(v))));
    ctx.strokeStyle = c.avgLine;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 底部时间
    ctx.fillStyle = c.axisText;
    ctx.textAlign = "left";
    ctx.fillText("09:30", padL, height - 6);
    ctx.textAlign = "center";
    ctx.fillText("11:30/13:00", padL + plotW / 2, height - 6);
    ctx.textAlign = "right";
    ctx.fillText("15:00", width - padR, height - 6);

    // 更新标题与 KPI
    document.getElementById("marketChartTitle").textContent = m.title;
    document.getElementById("mTurnover").textContent = m.turnover;
    const upDownEl = document.getElementById("mUpDown");
    upDownEl.textContent = m.upDown;
    upDownEl.className = "val " + m.upDownClass;
    document.getElementById("mLimitStats").textContent = m.limitStats;
    document.getElementById("mHeight").textContent = m.height;

    const tempEl = document.getElementById("mTempLabel");
    tempEl.textContent = m.tempLabel;
    tempEl.className = "mono " + m.tempClass;
    document.getElementById("mThermoNeedle").style.left = m.temp + "%";
    document.getElementById("mStrategyText").textContent = m.strategy;

    // 分布柱状图
    const barsEl = document.getElementById("breadthBars");
    const maxCnt = Math.max(...m.dist.map((d) => d.cnt));
    barsEl.innerHTML = m.dist.map((d) => {
      const hPct = Math.max(8, Math.round((d.cnt / maxCnt) * 74));
      return `
        <div class="b-col">
          <span class="b-cnt mono">${d.cnt}</span>
          <div class="b-bar" style="height:${hPct}px;background:${d.col};"></div>
          <span class="b-lbl">${d.lbl}</span>
        </div>`;
    }).join("");
  }

  function initBreadthSimulator() {
    document.querySelectorAll("#marketPresetTabs .tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#marketPresetTabs .tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentMarketKey = btn.dataset.market;
        markLabDone("breadthLab");
        drawBreadthDashboard();
      });
    });
    drawBreadthDashboard();
  }

  /* =====================================================================
     7. 第④段：A股四大真实历史经典战役复盘剧场
     ===================================================================== */
  const caseStudies = [
    {
      title: "真实战役 1：东方财富（300059）· 900.38 亿史诗天量滞涨见顶",
      subtitle: "历史公开行情复盘（2024.09.24 – 2024.10.09）· 成交额中军与天量天价逃生课",
      tag: "史诗天量逃生课",
      tagClass: "signal-warn",
      factPeriod: "300059 · 2024.09.24–10.09",
      factPrice: "10.09 冲高超+19% 收24.90元(+2.22%)",
      factVol: "900.38亿元(破A股纪录) · 换手25.92%",
      factLesson: "成交额中军 · 天量滞涨 · 跌破黄线逃生",
      klineNote: "10月9日(高亮)放900亿历史天量长上影",
      intradayNote: "早盘飙升超+19% → 放量跌破均价线回落至+2.22%",
      dim1: "9·24政策行情点燃全市场情绪，10月8日节后首日A股成交破3.4万亿；10月9日情绪极度亢奋后遭遇兑现大潮。",
      dim2: "作为创业板 20cm 互联网券商绝对容量中军，其单日成交额占全市场约 3%，直接决定整个金融科技板块的强弱。",
      dim3: "10月9日全天爆出 900.38 亿元（打破中国石油 2007 年 699.9 亿尘封 17 年的 A 股纪录），换手高达 25.92%，但收盘仅涨 2.22%，典型“天量天价滞涨长上影”。",
      dim4: "早盘高开高走冲至 +19% 逼近涨停却封不住，随后量能断层并放量跌破黄色均价线，逐笔持续出现数千手级别主力卖单（S▼），反抽均价线无力。",
      wrong: "沉浸在节前连续 20cm 暴涨的亢奋中，看到早盘大涨 +18% 怕踏空满仓追进；跌破分时均价线后仍幻想“牛市回调就是买点”拒绝止盈。",
      right: "职业选手盯紧两个硬指标：① 早盘 15 分钟推算全天成交额直奔 800~900 亿天量级却封不住板；② 分时放量跌破均价黄线且反抽受阻。果断锁定暴利离场，完美避开后续深度回调！",
      klines: [
        [10.8, 11.4, 10.7, 11.3, 42], [11.4, 12.6, 11.3, 12.5, 95], [12.7, 13.8, 12.5, 13.7, 125],
        [14.0, 15.4, 13.9, 15.3, 155], [16.2, 17.5, 16.0, 17.4, 180], [18.5, 20.3, 18.2, 20.3, 210],
        [24.3, 24.36, 23.6, 24.36, 290], [26.8, 29.0, 23.8, 24.9, 900], [24.2, 24.8, 21.6, 22.1, 460],
        [22.0, 23.1, 20.8, 21.4, 340], [21.3, 22.0, 19.9, 20.5, 280], [20.4, 21.4, 20.1, 21.0, 250]
      ],
      hlIndex: 7,
      intraday: [10.0, 14.5, 19.1, 16.2, 13.5, 10.8, 12.1, 8.4, 6.2, 4.5, 3.8, 2.9, 3.4, 2.5, 2.2],
      intradayAvg: [10.0, 12.6, 15.2, 15.5, 14.9, 13.8, 13.4, 12.3, 11.2, 10.1, 9.2, 8.4, 7.8, 7.3, 6.9],
      markers: [
        { i: 2, text: "冲+19%封板失败", color: "#f59e0b" },
        { i: 4, text: "放量破黄线(逃生!)", color: "#10b981" },
        { i: 6, text: "反抽不过彻底转弱", color: "#10b981" }
      ]
    },
    {
      title: "真实战役 2：深圳华强（000062）· 17天16板(+377%)情绪周期全演绎",
      subtitle: "历史公开行情复盘（2024.08.15 – 2024.09.09）· 盘前竞价弱转强与情绪拐点风控",
      tag: "情绪周期总龙头",
      tagClass: "signal-bull",
      factPeriod: "000062 · 2024.08.15–09.09",
      factPrice: "8.15起步 → 9.06收41.55元(+377%)",
      factVol: "17天16板 · 9.09见顶快速跌停",
      factLesson: "9:20竞价弱转强 · 分歧转一致 · 退潮核按钮",
      klineNote: "17天16板主升 → 第11日(高亮)9.06见顶，次日9.09跌停",
      intradayNote: "典型分歧日后的竞价弱转强换手回封模型",
      dim1: "2024年8月下旬大盘整体偏弱缩量，资金高度抱团唯一核心主线“华为海思”，深圳华强成为全市场情绪绝对标杆。",
      dim2: "从首板启动后迅速确立总龙头地位，带动科森科技、大众系及消费电子补涨梯队反复发酵，17 个交易日走出 16 个涨停板。",
      dim3: "主升中段多次上演“前一日放量分歧烂板/断板 → 次日 9:20 后竞价爆量高开抢筹（弱转强）”的教科书级换手接力。",
      dim4: "关键转折点出现在 2024年9月6日触及 41.55 元极值后，下一个交易日 9月9日 竞价不及预期并开盘快速跳水封死跌停，标志总龙头情绪周期彻底结束！",
      wrong: "在低位换手分歧时不敢看，等到 16 板绝对高位（40元+）彻底情绪上头追高接最后一棒，9月9日跌停时还幻想“龙头有反核”死扛深套。",
      right: "核心纪律：① 弱转强买点只在“分歧次日 9:20 竞价爆量抢筹 + 板块助攻”时参与；② 一旦高位出现“竞价不及预期 + 开盘直线砸破均价线”，必须无条件第一时间斩仓！",
      klines: [
        [9.5, 10.5, 9.5, 10.5, 48], [11.5, 11.6, 11.4, 11.6, 35], [12.7, 12.8, 12.6, 12.8, 42],
        [14.0, 14.1, 13.8, 14.1, 78], [15.5, 16.5, 15.2, 15.8, 165], [16.6, 17.4, 16.3, 17.4, 142],
        [19.1, 19.1, 18.8, 19.1, 110], [21.0, 23.2, 20.6, 23.2, 158], [26.8, 29.8, 26.2, 29.8, 188],
        [33.5, 37.8, 33.1, 37.8, 210], [39.2, 41.55, 38.4, 41.55, 245], [38.2, 38.8, 37.4, 37.4, 195]
      ],
      hlIndex: 10,
      intraday: [4.8, 3.6, 3.1, 4.4, 6.8, 8.9, 10.0, 10.0, 8.2, 7.6, 9.4, 10.0, 10.0, 10.0, 10.0],
      intradayAvg: [4.8, 4.2, 3.8, 4.0, 4.8, 5.9, 6.8, 7.5, 7.6, 7.6, 8.1, 8.6, 8.9, 9.2, 9.4],
      markers: [
        { i: 0, text: "9:20竞价弱转强+4.8%", color: "#f59e0b" },
        { i: 2, text: "回踩黄线承接买点", color: "#38bdf8" },
        { i: 11, text: "换手充分爆量回封", color: "#ef4444" }
      ]
    },
    {
      title: "真实战役 3：中际旭创（300308）· AI算力 800G 机构趋势中军波段",
      subtitle: "历史公开行情复盘（2023.03 – 2023.06）· K线均线结构、量增价涨与多周期共振",
      tag: "机构趋势教科书",
      tagClass: "signal-bull",
      factPeriod: "300308 · 2023.03–2023.06",
      factPrice: "3月初约32元启动 · 数月大涨数倍",
      factVol: "日成交从数亿跃升至数十亿级中军",
      factLesson: "多头排列 · 缩量回踩MA10 · 45°机构分时",
      klineNote: "趋势中军标准节奏：放量突破 → 缩量踩MA10 → 阶梯主升",
      intradayNote: "典型机构主导分时：沿均价黄线 45° 流畅台阶式推升",
      dim1: "2023年全球生成式 AI 爆发，800G 高速光模块进入海外头部云厂实质采购放量期，基本面业绩预期持续上修。",
      dim2: "成为 CPO/光模块板块绝对容量中军，吸引内资公募、北向深股通与大游资共同驻扎，日成交额跃居全市场科技股前列。",
      dim3: "成交量呈现标准的“拉升温和放量、回调缩量至前高量 40%~50%”的机构建仓锁筹节奏，绝非杂乱无章的一日游脉冲。",
      dim4: "分时图极具机构辨识度：早盘稳健放量站稳均价黄线后，沿 35°~45° 斜率台阶式推进，逐笔频繁出现大单少笔（机构算法拆单+主动扫货）。",
      wrong: "习惯追涨停板的小票思维，看不上每天温和涨 3%~6% 的大中军；或者涨一天就害怕回调卖飞，错失整段数倍趋势主升浪。",
      right: "职业趋势选手的核心武器：用“周/日线多头排列（MA5>MA10>MA20）”锁定主升中军，专等每次缩量回踩 MA10/MA20 止跌 + 60 分钟放量拐点时从容低吸，以有效跌破 MA20 为移动止盈线！",
      klines: [
        [32.0, 34.2, 31.8, 33.8, 38], [34.0, 38.5, 33.6, 38.1, 76], [38.2, 43.0, 37.8, 42.4, 92],
        [42.2, 44.5, 40.5, 41.2, 58], [41.0, 42.0, 39.2, 40.1, 42], [40.2, 44.8, 39.8, 44.5, 86],
        [44.6, 51.2, 44.2, 50.6, 118], [50.5, 56.8, 49.8, 55.9, 134], [55.8, 57.5, 52.8, 53.6, 74],
        [53.5, 54.8, 51.6, 52.9, 55], [53.2, 60.5, 53.0, 59.8, 128], [60.2, 68.4, 59.5, 67.6, 148]
      ],
      hlIndex: 10,
      intraday: [0.8, 1.9, 3.1, 2.4, 2.8, 4.2, 5.1, 4.6, 5.8, 6.7, 6.4, 7.5, 8.2, 8.0, 8.9],
      intradayAvg: [0.8, 1.4, 2.2, 2.3, 2.5, 3.1, 3.7, 4.0, 4.5, 5.0, 5.3, 5.8, 6.2, 6.5, 6.9],
      markers: [
        { i: 3, text: "缩量踩黄线低吸", color: "#38bdf8" },
        { i: 8, text: "45°台阶稳健推升", color: "#ef4444" },
        { i: 14, text: "尾盘稳收近最高价", color: "#ef4444" }
      ]
    },
    {
      title: "真实战役 4：大众交通（600611）· 33.22% 死亡换手与高位筹码派发",
      subtitle: "历史公开行情复盘（2024.07.08 – 2024.08.28）· 死亡换手率、龙虎榜与退潮避坑",
      tag: "死亡换手避坑课",
      tagClass: "signal-bear",
      factPeriod: "600611 · 2024.07.08–08.28",
      factPrice: "7.08约2.77元 → 7.30摸高10.20元(+265%)",
      factVol: "7.31换手33.22% · 成交超52亿(8月持续22-28%)",
      factLesson: "高位>30%死亡换手 · 散户接盘 · 筑顶派发",
      klineNote: "7.30触顶10.20元，7.31(高亮)33.22%天量换手进入筑顶",
      intradayNote: "高位巨量宽幅震荡：脉冲诱多 + 大单砸盘 + 散户多笔接盘",
      dim1: "2024年7月无人驾驶（萝卜快跑）引发超级题材风口，大众交通 15 天 9 板，从约 2.77 元飙升至 7月30日 最高 10.20 元（区间涨幅超 265%）。",
      dim2: "公司先后发布十余次异常波动与风险提示公告澄清无人驾驶业务短期无实质营收贡献，高股价与业绩严重背离。",
      dim3: "7月31日单日换手率飙升至 33.22%、成交额超 52 亿元，8月持续维持 22%~28% 高换手！龙虎榜频繁出现散户大本营席位大规模接盘，筹码从游资向散户全面派发。",
      dim4: "高位盘口特征极为明显：早盘急拉冲高诱多制造“还要连板”幻觉，但逐笔大卖单（S）持续压制、分时多次跌破均价黄线，尾盘偶有反抽却再难有效站稳前高。",
      wrong: "看到总龙头每天成交 50 亿热度第一，把高位 30% 以上的死亡换手误认为“超级承接”，在 9~10 元震荡筑顶区反复抄底做 T，最终在退潮中深度被套。",
      right: "职业风控铁律：当纯概念标的连涨 250%+ 且出现 >30% 死亡换手、龙虎榜散户席位霸榜、股价无法创有效新高时，只卖不买，坚决不赚“鱼尾最后一枚铜板”！",
      klines: [
        [2.8, 3.1, 2.77, 3.08, 35], [3.38, 3.39, 3.35, 3.39, 42], [3.73, 3.73, 3.68, 3.73, 55],
        [4.10, 4.50, 4.05, 4.50, 98], [4.95, 5.45, 4.88, 5.45, 130], [6.00, 6.60, 5.90, 6.60, 165],
        [7.26, 7.98, 7.10, 7.98, 210], [8.60, 9.65, 8.45, 9.52, 260], [9.80, 10.20, 9.10, 9.68, 310],
        [9.40, 10.05, 8.72, 8.95, 365], [8.80, 9.35, 8.15, 8.30, 290], [8.20, 8.55, 7.52, 7.65, 250]
      ],
      hlIndex: 9,
      intraday: [2.5, 6.2, 4.1, 7.0, 3.2, 1.0, 2.2, -1.4, -3.6, -2.5, -4.8, -6.1, -5.2, -6.8, -7.5],
      intradayAvg: [2.5, 4.4, 4.3, 5.1, 4.6, 3.8, 3.5, 2.5, 1.4, 0.8, -0.2, -1.2, -1.9, -2.6, -3.3],
      markers: [
        { i: 3, text: "高位诱多冲高+7%", color: "#f59e0b" },
        { i: 5, text: "放量砸穿黄线!", color: "#10b981" },
        { i: 11, text: "33%换手筹码派发", color: "#10b981" }
      ]
    }
  ];

  let currentCaseIdx = 0;
  let caseAnimStep = 15;

  function drawCaseKline(cs) {
    const canvas = document.getElementById("caseKlineCanvas");
    if (!canvas) return;
    const { ctx, width, height } = setupCanvas(canvas, 230);
    const c = getThemeColors();
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 42, padR = 14, padT = 18, padB = 22;
    const kH = 135;
    const volTop = padT + kH + 10;
    const volH = height - volTop - padB;
    const plotW = width - padL - padR;

    const ks = cs.klines;
    const yMax = Math.max(...ks.map((d) => d[1])) * 1.04;
    const yMin = Math.min(...ks.map((d) => d[2])) * 0.96;
    const maxV = Math.max(...ks.map((d) => d[4])) * 1.15;
    const step = plotW / ks.length;
    const cw = Math.max(7, step * 0.54);
    const xOf = (i) => padL + step * (i + 0.5);
    const yOf = (v) => padT + ((yMax - v) / (yMax - yMin)) * kH;

    // 网格
    for (let g = 0; g <= 3; g++) {
      const y = padT + (g / 3) * kH;
      const v = yMax - (g / 3) * (yMax - yMin);
      ctx.strokeStyle = c.grid;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(width - padR, y); ctx.stroke();
      ctx.fillStyle = c.axisText;
      ctx.font = "10px monospace";
      ctx.textAlign = "right";
      ctx.fillText(v.toFixed(1), padL - 5, y + 3);
    }

    // 高亮关键教学日
    const hlIndex = typeof cs.hlIndex === "number" ? cs.hlIndex : 10;
    ctx.fillStyle = "rgba(56,189,248,0.14)";
    ctx.fillRect(xOf(hlIndex) - step * 0.45, padT, step * 0.9, height - padT - padB);

    ks.forEach((d, i) => {
      const [o, h, l, cl, v] = d;
      const col = cl >= o ? c.up : c.down;
      const x = xOf(i);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, yOf(h)); ctx.lineTo(x, yOf(l)); ctx.stroke();
      const top = yOf(Math.max(o, cl));
      const bot = yOf(Math.min(o, cl));
      ctx.fillStyle = col;
      ctx.fillRect(x - cw / 2, top, cw, Math.max(2, bot - top));
      const vh = (v / maxV) * (volH - 2);
      ctx.fillRect(x - cw / 2, volTop + volH - vh, cw, vh);
    });

    ctx.fillStyle = c.accent;
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("决胜日", xOf(hlIndex), height - 5);
  }

  function drawCaseIntraday(cs, stepCount) {
    const canvas = document.getElementById("caseIntradayCanvas");
    if (!canvas) return;
    const { ctx, width, height } = setupCanvas(canvas, 230);
    const c = getThemeColors();
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 46, padR = 16, padT = 20, padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const pts = cs.intraday;
    const avgs = cs.intradayAvg;
    const count = Math.min(pts.length, Math.max(1, stepCount));

    const maxAbs = Math.max(6, ...pts.map(Math.abs)) * 1.12;
    const xOf = (i) => padL + (i / (pts.length - 1)) * plotW;
    const yOf = (v) => padT + ((maxAbs - v) / (2 * maxAbs)) * plotH;

    // 网格与零轴
    [-1, -0.5, 0, 0.5, 1].forEach((f) => {
      const val = f * maxAbs;
      const y = yOf(val);
      ctx.strokeStyle = f === 0 ? c.zeroLine : c.grid;
      if (f === 0) ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(width - padR, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = f > 0 ? c.up : f < 0 ? c.down : c.axisText;
      ctx.font = "10px monospace";
      ctx.textAlign = "right";
      ctx.fillText((val >= 0 ? "+" : "") + val.toFixed(0) + "%", padL - 6, y + 3);
    });

    // 均价黄线
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      if (i === 0) ctx.moveTo(xOf(i), yOf(avgs[i]));
      else ctx.lineTo(xOf(i), yOf(avgs[i]));
    }
    ctx.strokeStyle = c.avgLine;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 分时白线
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      if (i === 0) ctx.moveTo(xOf(i), yOf(pts[i]));
      else ctx.lineTo(xOf(i), yOf(pts[i]));
    }
    ctx.strokeStyle = c.priceLine;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 关键节点标注
    cs.markers.forEach((mk) => {
      if (count - 1 >= mk.i) {
        const mx = xOf(mk.i), my = yOf(pts[mk.i]);
        ctx.fillStyle = mk.color;
        ctx.beginPath(); ctx.arc(mx, my, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.font = "bold 10.5px sans-serif";
        const tw = ctx.measureText(mk.text).width + 10;
        const bx = Math.min(width - padR - tw, Math.max(padL + 2, mx - tw / 2));
        const by = my > padT + 38 ? my - 25 : my + 12;
        ctx.fillStyle = c.labelBg;
        ctx.strokeStyle = mk.color;
        drawRoundRect(ctx, bx, by, tw, 18, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#f8fafc";
        ctx.textAlign = "left";
        ctx.fillText(mk.text, bx + 5, by + 12.5);
      }
    });

    ctx.fillStyle = c.axisText;
    ctx.font = "10px monospace";
    ctx.textAlign = "left"; ctx.fillText("09:30", padL, height - 6);
    ctx.textAlign = "center"; ctx.fillText("11:30/13:00", padL + plotW / 2, height - 6);
    ctx.textAlign = "right"; ctx.fillText("15:00", width - padR, height - 6);
  }

  function renderCaseStudy(idx, animate) {
    currentCaseIdx = idx;
    const cs = caseStudies[idx];
    document.getElementById("caseTitle").textContent = cs.title;
    document.getElementById("caseSubtitle").textContent = cs.subtitle;
    const tagEl = document.getElementById("caseResultTag");
    tagEl.textContent = cs.tag;
    tagEl.className = "signal-badge " + cs.tagClass;
    document.getElementById("caseFactPeriod").textContent = cs.factPeriod;
    document.getElementById("caseFactPrice").textContent = cs.factPrice;
    document.getElementById("caseFactVol").textContent = cs.factVol;
    document.getElementById("caseFactLesson").textContent = cs.factLesson;
    document.getElementById("caseKlineNote").textContent = cs.klineNote;
    document.getElementById("caseIntradayNote").textContent = cs.intradayNote;
    document.getElementById("caseDim1").textContent = cs.dim1;
    document.getElementById("caseDim2").textContent = cs.dim2;
    document.getElementById("caseDim3").textContent = cs.dim3;
    document.getElementById("caseDim4").textContent = cs.dim4;
    document.getElementById("caseWrong").textContent = cs.wrong;
    document.getElementById("caseRight").textContent = cs.right;

    drawCaseKline(cs);

    if (timers.caseAnim) {
      clearInterval(timers.caseAnim);
      timers.caseAnim = null;
    }

    if (animate) {
      caseAnimStep = 1;
      drawCaseIntraday(cs, caseAnimStep);
      timers.caseAnim = setInterval(() => {
        caseAnimStep++;
        drawCaseIntraday(cs, caseAnimStep);
        if (caseAnimStep >= cs.intraday.length) {
          clearInterval(timers.caseAnim);
          timers.caseAnim = null;
        }
      }, 140);
    } else {
      caseAnimStep = cs.intraday.length;
      drawCaseIntraday(cs, caseAnimStep);
    }
  }

  function initCaseTheatre() {
    document.querySelectorAll("#caseTabs .scenario-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#caseTabs .scenario-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        markLabDone("caseTheatre");
        renderCaseStudy(Number(btn.dataset.case), true);
      });
    });

    const replayBtn = document.getElementById("caseReplayBtn");
    if (replayBtn) {
      replayBtn.addEventListener("click", () => {
        markLabDone("caseTheatre");
        renderCaseStudy(currentCaseIdx, true);
      });
    }

    renderCaseStudy(0, false);
  }

  /* =====================================================================
     8. 第⑤段：10 道专业选手级看盘实战测验（含真实案例与逐笔/竞价读图）
     ===================================================================== */
  const quizData = [
    {
      q: "观察左侧集合竞价模拟图：某股 9:16 挂满涨停买单，但 9:20 刚过涨停大单瞬间消失，匹配价骤降至 +0.8%。这说明什么？",
      visual: "auctionDrop",
      caption: "模拟集合竞价匹配价走势（虚线为 9:20 不可撤单分水岭）",
      options: [
        "主力诚意极足，开盘后会立刻秒板，应马上挂涨停追买",
        "9:15-9:20 属于可撤单诱多试盘，真实做多资金不足，应提高警惕",
        "交易所系统故障，9:25 会自动恢复涨停价格",
        "说明散户惜售筹码高度锁定"
      ],
      answer: 1,
      explain: "A股集合竞价 9:15-9:20 允许撤单，主力常用虚挂涨停吸引眼球；9:20-9:25 不可撤单才代表真金白银的筹码意向。9:20 撤单跳水是典型的竞价演戏。"
    },
    {
      q: "盘前 9:25 集合竞价结束：某昨日全天成交 12 亿元的主线标的，今日 9:20 后未撤单且竞价成交 1.8 亿元（开盘爆量比 15%），并高开 +4.2% 且板块有 3 只助攻。职业选手如何定性？",
      visual: null,
      options: [
        "竞价才 1.8 亿太少了，属于无量阴跌",
        "达到 10%~20% 的标准强预期爆量区间且有板块共振，重点观察开盘回踩均价黄线的承接买点",
        "直接无脑满仓追买，不用看止损位",
        "竞价金额完全没有参考价值"
      ],
      answer: 1,
      explain: "开盘爆量比 = 今日竞价额 ÷ 昨日全天成交额。正常个股仅 2%~5%，达到 10%~20% 且 9:20 后真实撮合并获板块共振，是极具含金量的资金强共识信号。"
    },
    {
      q: "盯 Level-2 分时成交明细（Tick）时，发现某关键突破价位瞬间成交一笔「960 手 / 3 笔 / 主买 B」，而另一只跟风股同一秒成交「960 手 / 92 笔 / 主买 B」。两者本质区别是？",
      visual: null,
      options: [
        "手数都是 960 手，完全没有任何区别",
        "前者均笔 320 手，属于机构或一线游资单笔真扫货；后者均笔仅 10 手，是散户跟风拥挤买入",
        "笔数越多说明主力实力越强",
        "主买 B 代表主力在卖出"
      ],
      answer: 1,
      explain: "现手 ÷ 笔数 = 均笔手数！大单少笔（B）往往是真主力直接扫掉上方卖盘的进攻动作；大单多笔则多为散户情绪化跟风，接力承接力天差地别。"
    },
    {
      q: "复盘真实历史案例：2024 年 10 月 9 日东方财富（300059）早盘暴涨超 +19% 创历史新高，但封板失败后放量跌破均价黄线，全天创出 900.38 亿史诗天量（换手 25.92%）却仅微涨 2.22%。这属于哪类经典盘面信号？",
      visual: "stagCandle",
      caption: "连涨高位巨量长上影线 + 天量换手滞涨结构",
      options: [
        "高位“天量天价滞涨”，前期获利盘借极度亢奋情绪集中兑现，跌破黄线即明确逃生点",
        "低位仙人指路，主力刚刚建仓完毕",
        "筹码高度锁仓，一分未卖",
        "地量地价底部信号"
      ],
      answer: 0,
      explain: "连续暴涨后的历史级天量 + 高换手 + 长上影冲高回落，说明买盘承接力已达极限、获利筹码大举派发。分时放量跌破均价黄线且反抽不过是最清晰的止盈逃生信号。"
    },
    {
      q: "观察左侧个股分时图：早盘急拉冲高后未能封板，随后放量跌破黄色均价线，且两次反抽均受阻于黄线下方。此时短线信号偏向？",
      visual: "breakAvg",
      caption: "白线=即时价，黄线=当日均价线（全体买入者平均成本）",
      options: [
        "强势洗盘信号，应重仓加码抄底",
        "当日买入筹码整体转为套牢，反抽无力属于明确转弱/离场预警",
        "均价黄线没有参考意义，只看涨跌幅即可",
        "必然会在下午 14:30 封死涨停"
      ],
      answer: 1,
      explain: "黄线是当日全体买方的平均持仓成本。白线有效跌破黄线且反抽受阻，说明上方形成集中套牢抛压，短线资金已由多转空，应优先风控。"
    },
    {
      q: "早盘 9:45（开盘刚满 15 分钟），你关注的趋势中军已成交 4.0 亿元，而它昨日全天总成交额为 20.0 亿元。按 A 股首 15 分钟经验倍率（×8.5）估算，今日全天大概率呈现什么量能格局？",
      visual: null,
      options: [
        "全天预计仅成交 10 亿元，严重缩量",
        "预估全天成交约 34 亿元（约昨日 1.7 倍），属于健康的温和放量增量推进",
        "预估全天成交 200 亿元，必然涨停",
        "早盘 15 分钟无法估算全天成交额"
      ],
      answer: 1,
      explain: "A股开盘首 15 分钟通常占全天成交的 11%~13%（经验倍率约 ×8~9）。4.0 × 8.5 = 34 亿元，为昨日的 1.7 倍，正好落在 1.3~2.2 倍最健康的温和增量区间。"
    },
    {
      q: "观察左侧大盘分时图：上证白线（权重）大涨 +1.1%，而黄线（中小盘）大跌 -2.1%，全市场近 4000 只个股下跌。这种格局通常意味着？",
      visual: "splitMarket",
      caption: "上证领先指标：白线(大盘权重) vs 黄线(中小盘等权)",
      options: [
        "全面大牛市主升浪，闭眼满仓追高题材股",
        "权重护盘导致“赚指数不赚钱”，题材亏钱效应明显，应控仓防守",
        "中小盘即将集体涨停，权重会补跌",
        "与个股赚钱效应完全无关"
      ],
      answer: 1,
      explain: "白线大幅高于黄线且黄线水下跳水，属于典型的“权重护盘、中小盘抽血”格局，全市场容错率很低，切忌看到大盘红盘就盲目追涨高位题材。"
    },
    {
      q: "回顾真实案例大众交通（600611）2024 年 7 月底走势：连涨超 265% 后，7 月 31 日单日换手高达 33.22%、龙虎榜散户席位霸榜、股价无法再创有效新高。职业选手最合理的动作是？",
      visual: null,
      options: [
        "高位换手率越高说明人气越旺，满仓加杠杆接力",
        "典型高位“死亡换手（>30%）+ 筹码向散户派发”筑顶信号，坚持只卖不买严控风险",
        "立刻抄底做 T 摊薄成本",
        "忽略换手率，只看 K 线红绿"
      ],
      answer: 1,
      explain: "低位换手是主力建仓，高位连涨翻倍后的 >30% 死亡换手则是筹码全面松动派发，职业交易员在风险收益比极度恶化时坚决不赚鱼尾最后一分钱。"
    },
    {
      q: "观察左侧分时图：某股全天缩量趴在水下 -1.8%，同板块毫无异动，却在 14:48 突然 3 分钟直线拉升至 +5.5%。老手通常如何看待？",
      visual: "tailSneak",
      caption: "全天弱势震荡，14:48 尾盘突然孤立直线拉升",
      options: [
        "绝佳尾盘抢筹机会，14:55 全仓追进吃次日大肉",
        "大概率是主力尾盘偷袭做图诱多，次日极易低开闷杀，宁可错过不追高",
        "说明全行业突发重大利好，所有同类股都会跟涨",
        "代表当日承接力度极强"
      ],
      answer: 1,
      explain: "真正的资金抢筹多有板块共振且全天承接稳健；14:48 后孤立无板块配合的突击直拉成本极低，往往是为了吸引盘后选股器目光、便于次日早盘低开派发。"
    },
    {
      q: "关于职业选手常用的「多周期共振」看盘纪律，以下哪一项操作最符合专业规范？",
      visual: null,
      options: [
        "只看 1 分钟分时图冲高就立刻满仓追涨，从不看日线位置",
        "先看日线确认多头趋势与均线支撑（如回踩MA10不破）→ 再看60分钟确认波段拐点 → 最后用分时回踩均价黄线精确入场并预设止损位",
        "日线正处于空头下跌通道，但只要 5 分钟翻红就重仓抄底",
        "买入后从来不设止损，深套了就改做长期价值投资"
      ],
      answer: 1,
      explain: "小周期必须服从大周期！多周期共振体系用大周期过滤掉 70% 的逆势假信号，再用小周期找到极小止损空间的精确买点，实现正期望值复利。"
    },
    {
      q: "观察左侧国债利率-价格跷跷板图：假设你持有 30 年期超长期特别国债（修正久期约 19 年），若市场利率（YTM）突然下行 20bp（0.20%），该国债二级市场净价大约会如何变化？",
      visual: "bondQuiz",
      caption: "国债定价铁律：价格变动(%) ≈ -修正久期 × 利率变动(bp) ÷ 100",
      options: [
        "国债价格永远固定在 100 元，不会有任何变化",
        "利率下行利空债券，价格会大跌约 3.8%",
        "利率与债价成反比，净价大约上涨 3.8% 左右（10 万元约浮盈 3800 元）",
        "价格会翻倍暴涨 100%"
      ],
      answer: 2,
      explain: "债券价格与市场利率成反比！根据久期公式 ΔP% ≈ -19 × (-20) / 100 = +3.8%（叠加正凸性实际略高于 3.8%）。反之若利率反弹 20bp，30 年期长债也会显著回撤近 3.8%。"
    },
    {
      q: "关于 A 股证券账户实盘操作「国债逆回购」（沪 204001 / 深 131810），以下哪项操作与规则完全正确？",
      visual: null,
      options: [
        "必须 10 万元起投，且下单方向选“买入”",
        "沪深统一 1000 元起投，下单方向选“卖出”；每周四 14:30-14:55 卖出 1 天期可一次赚取 3 天利息，且周五 9:30 资金自动可用买股",
        "15:00 股市收盘后就绝对不能下单了，且周五卖 1 天期也能赚 3 天利息",
        "1 天期手续费高达千分之一，非常昂贵"
      ],
      answer: 1,
      explain: "沪深国债逆回购均已统一为 1000 元起（10 张整数倍），方向选“卖出”（借出资金），1 天期手续费仅十万分之一（10 万元仅 1 元），交易时间延长至 15:30；周四卖 1 天期计周五/周六/周日共 3 天息，且次日 9:30 自动可用买股票！"
    }
  ];

  let quizIndex = 0;
  let userAnswers = new Array(quizData.length).fill(null);

  function drawQuizVisual(type) {
    const canvas = document.getElementById("quizCanvas");
    if (!canvas || !type) return;
    const { ctx, width, height } = setupCanvas(canvas, 220);
    const c = getThemeColors();
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, width, height);

    const pad = 28;
    const w = width - pad * 2;
    const h = height - pad * 2;

    // 零轴参考线
    ctx.strokeStyle = c.zeroLine;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(pad, pad + h * 0.55); ctx.lineTo(width - pad, pad + h * 0.55); ctx.stroke();
    ctx.setLineDash([]);

    const drawPoly = (pts, color, lw) => {
      ctx.beginPath();
      pts.forEach((p, i) => {
        const x = pad + p[0] * w, y = pad + p[1] * h;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.stroke();
    };

    if (type === "auctionDrop") {
      const sx = pad + w * 0.5;
      ctx.fillStyle = "rgba(245,158,11,0.1)";
      ctx.fillRect(pad, pad, w * 0.5, h);
      ctx.strokeStyle = c.avgLine;
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(sx, pad); ctx.lineTo(sx, height - pad); ctx.stroke();
      ctx.setLineDash([]);
      drawPoly([[0, 0.45], [0.15, 0.12], [0.47, 0.12], [0.51, 0.52], [0.75, 0.50], [1, 0.48]], c.priceLine, 2.4);
      ctx.fillStyle = c.avgLine; ctx.font = "bold 11px sans-serif";
      ctx.fillText("9:15-9:20 挂涨停", pad + 6, pad + 14);
      ctx.fillStyle = c.down;
      ctx.fillText("9:20 撤单骤降!", sx + 6, pad + 14);
    } else if (type === "breakAvg") {
      drawPoly([[0, 0.5], [0.18, 0.2], [0.35, 0.32], [0.52, 0.58], [0.66, 0.48], [0.8, 0.65], [1, 0.82]], c.priceLine, 2.4);
      drawPoly([[0, 0.5], [0.2, 0.36], [0.45, 0.40], [0.7, 0.46], [1, 0.55]], c.avgLine, 2);
      ctx.fillStyle = c.down; ctx.font = "bold 11px sans-serif";
      ctx.fillText("跌破黄线反抽不过 ↓", pad + w * 0.48, pad + h * 0.36);
    } else if (type === "splitMarket") {
      drawPoly([[0, 0.55], [0.25, 0.46], [0.55, 0.36], [0.8, 0.30], [1, 0.26]], c.priceLine, 2.4);
      drawPoly([[0, 0.56], [0.25, 0.66], [0.55, 0.78], [0.8, 0.86], [1, 0.90]], c.avgLine, 2.4);
      ctx.fillStyle = c.priceLine; ctx.font = "bold 11px sans-serif";
      ctx.fillText("白线权重 +1.1%", width - pad - 96, pad + h * 0.22);
      ctx.fillStyle = c.avgLine;
      ctx.fillText("黄线中小盘 -2.1%", width - pad - 108, pad + h * 0.84);
    } else if (type === "stagCandle") {
      const bars = [
        [0.78, 0.62, 0.82, 0.65, true, 0.25],
        [0.65, 0.50, 0.68, 0.52, true, 0.32],
        [0.52, 0.36, 0.55, 0.39, true, 0.40],
        [0.39, 0.24, 0.42, 0.28, true, 0.48],
        [0.28, 0.06, 0.32, 0.29, false, 0.95]
      ];
      bars.forEach((b, i) => {
        const x = pad + (i + 0.8) * (w / 5.6);
        const col = b[4] ? c.up : c.down;
        ctx.strokeStyle = col; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, pad + b[1] * h * 0.72); ctx.lineTo(x, pad + b[2] * h * 0.72); ctx.stroke();
        const top = pad + Math.min(b[0], b[3]) * h * 0.72;
        const bh = Math.max(4, Math.abs(b[3] - b[0]) * h * 0.72);
        ctx.fillStyle = col;
        ctx.fillRect(x - 10, top, 20, bh);
        const vh = b[5] * (h * 0.24);
        ctx.fillRect(x - 10, height - pad - vh, 20, vh);
      });
      ctx.fillStyle = c.avgLine; ctx.font = "bold 11px sans-serif";
      ctx.fillText("天量长上影!", pad + w * 0.66, pad + 14);
    } else if (type === "tailSneak") {
      drawPoly([[0, 0.62], [0.2, 0.68], [0.45, 0.72], [0.7, 0.70], [0.84, 0.68], [0.92, 0.36], [1, 0.16]], c.priceLine, 2.5);
      drawPoly([[0, 0.62], [0.4, 0.67], [0.84, 0.69], [1, 0.56]], c.avgLine, 1.8);
      ctx.fillStyle = c.up; ctx.font = "bold 11px sans-serif";
      ctx.fillText("14:48 突然直拉+5.5%!", pad + w * 0.52, pad + h * 0.22);
    } else if (type === "bondQuiz") {
      // 国债利率-价格反比曲线示意
      ctx.beginPath();
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const x = pad + t * w;
        const y = pad + (0.14 + 0.72 * Math.pow(t, 1.15)) * h;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = c.accent; ctx.lineWidth = 2.6; ctx.stroke();
      // 标注利率下行 -20bp 点
      const px = pad + 0.3 * w, py = pad + (0.14 + 0.72 * Math.pow(0.3, 1.15)) * h;
      ctx.fillStyle = c.up; ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c.up; ctx.font = "bold 11px sans-serif";
      ctx.fillText("利率 -20bp → 价格?", px + 10, py - 4);
      ctx.fillStyle = c.axisText; ctx.font = "10px sans-serif";
      ctx.fillText("低利率(左) ————————→ 高利率(右)", pad + 10, height - 8);
    }
  }

  function renderQuiz() {
    const item = quizData[quizIndex];
    const answered = userAnswers[quizIndex];
    const correctCount = userAnswers.reduce((s, a, i) => s + (a === quizData[i].answer ? 1 : 0), 0);

    document.getElementById("quizCounter").textContent = `第 ${quizIndex + 1} 题 / 共 ${quizData.length} 题`;
    document.getElementById("quizLiveScore").textContent = `当前得分：${Math.round((correctCount / quizData.length) * 100)} 分`;
    document.getElementById("quizProgressFill").style.width = `${((quizIndex + 1) / quizData.length) * 100}%`;

    const grid = document.getElementById("quizBodyGrid");
    const visBox = document.getElementById("quizVisualBox");
    if (item.visual) {
      grid.classList.add("has-visual");
      visBox.style.display = "block";
      document.getElementById("quizVisualCaption").textContent = item.caption || "";
      drawQuizVisual(item.visual);
    } else {
      grid.classList.remove("has-visual");
      visBox.style.display = "none";
    }

    document.getElementById("quizQuestionText").textContent = item.q;
    const keys = ["A", "B", "C", "D"];
    const optsEl = document.getElementById("quizOptions");
    optsEl.innerHTML = item.options.map((text, idx) => {
      let cls = "quiz-opt";
      if (answered !== null) {
        if (idx === item.answer) cls += " correct";
        else if (idx === answered) cls += " wrong";
      }
      return `
        <button class="${cls}" type="button" data-opt="${idx}" ${answered !== null ? "disabled" : ""}>
          <span class="quiz-opt-key">${keys[idx]}</span>
          <span>${text}</span>
        </button>`;
    }).join("");

    optsEl.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        userAnswers[quizIndex] = Number(btn.dataset.opt);
        renderQuiz();
      });
    });

    const expEl = document.getElementById("quizExplain");
    if (answered !== null) {
      const isOk = answered === item.answer;
      expEl.innerHTML = `<strong class="${isOk ? "text-down" : "text-up"}">${isOk ? "✅ 回答正确！" : "❌ 回答有误（正确答案：" + keys[item.answer] + "）"}</strong><br />${item.explain}`;
      expEl.classList.add("show");
    } else {
      expEl.classList.remove("show");
    }

    document.getElementById("quizPrevBtn").disabled = quizIndex === 0;
    const nextBtn = document.getElementById("quizNextBtn");
    nextBtn.textContent = quizIndex === quizData.length - 1 ? "提交并查看成绩 ✓" : "下一题 →";
  }

  function finishQuiz() {
    const correctCount = userAnswers.reduce((s, a, i) => s + (a === quizData[i].answer ? 1 : 0), 0);
    const score = Math.round((correctCount / quizData.length) * 100);
    if (appState.bestQuizScore === null || score > appState.bestQuizScore) {
      appState.bestQuizScore = score;
    }
    saveState();

    document.getElementById("quizQuestionArea").style.display = "none";
    document.getElementById("quizResultArea").style.display = "block";
    document.getElementById("quizFinalScore").textContent = `${score} 分`;

    let rank = "看盘入门学徒", msg = "建议重温第②段“分时盘口动画实验室”与第③段“四大陷阱辨析”，再挑战一次！";
    if (score >= 90) {
      rank = "🏆 职业级盘面观察家";
      msg = `答对 ${correctCount}/${quizData.length} 题！你已经掌握了竞价辨真伪、均价线攻防、黄白线情绪与量价背离的核心逻辑，记得把第⑥段每日 SOP 落到复盘纪律中。`;
    } else if (score >= 70) {
      rank = "⭐ 进阶实战交易者";
      msg = `答对 ${correctCount}/${quizData.length} 题！基础盘感已经非常扎实，可以点击“回到题目复看解析”补齐薄弱环节。`;
    }
    document.getElementById("quizRankBadge").textContent = rank;
    document.getElementById("quizResultMsg").textContent = msg;
  }

  function initQuiz() {
    document.getElementById("quizPrevBtn").addEventListener("click", () => {
      if (quizIndex > 0) {
        quizIndex--;
        renderQuiz();
      }
    });

    document.getElementById("quizNextBtn").addEventListener("click", () => {
      if (quizIndex < quizData.length - 1) {
        quizIndex++;
        renderQuiz();
      } else {
        finishQuiz();
      }
    });

    document.getElementById("quizRetryBtn").addEventListener("click", () => {
      userAnswers = new Array(quizData.length).fill(null);
      quizIndex = 0;
      document.getElementById("quizResultArea").style.display = "none";
      document.getElementById("quizQuestionArea").style.display = "block";
      renderQuiz();
    });

    document.getElementById("quizReviewBtn").addEventListener("click", () => {
      quizIndex = 0;
      document.getElementById("quizResultArea").style.display = "none";
      document.getElementById("quizQuestionArea").style.display = "block";
      renderQuiz();
    });

    renderQuiz();
  }

  /* =====================================================================
     9. 第⑥段：每日看盘 SOP 交互清单 (localStorage 持久化)
     ===================================================================== */
  function initSopChecklist() {
    const items = document.querySelectorAll("#sopChecklist .sop-item");
    const countEl = document.getElementById("sopCountDisplay");
    const resetBtn = document.getElementById("sopResetBtn");

    function syncSopUI() {
      let done = 0;
      items.forEach((item) => {
        const idx = Number(item.dataset.sop);
        const checked = !!appState.sopChecks[idx];
        if (checked) done++;
        item.classList.toggle("checked", checked);
        const cb = item.querySelector("input[type='checkbox']");
        if (cb) cb.checked = checked;
      });
      if (countEl) countEl.textContent = `${done} / ${items.length}`;
    }

    items.forEach((item) => {
      const idx = Number(item.dataset.sop);
      const cb = item.querySelector("input[type='checkbox']");
      cb.addEventListener("change", () => {
        appState.sopChecks[idx] = cb.checked;
        if (cb.checked) markLabDone("sopChecklist");
        saveState();
        syncSopUI();
      });
    });

    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        appState.sopChecks = [false, false, false, false, false, false];
        saveState();
        syncSopUI();
      });
    }

    syncSopUI();
  }

  /* =====================================================================
     10. 课程总目录（6章18节）+ 随身目录抽屉 + 12条必背重点速查表 + 掌握打卡
     ===================================================================== */
  const courseCatalog = [
    {
      stage: 1,
      ch: "第 1 章",
      duration: "约 5 分钟",
      title: "认识盘面与全局五维框架",
      focus: "重点：自上而下顺序 · T+1与涨跌停 · 分时/竞价/K线要素",
      items: [
        { label: "1.1 看盘五大核心维度概念卡", tag: "框架", target: "#dimGrid" },
        { label: "1.2 分时图 6 大要素互动解剖", tag: "图解", target: "#anatomyTabs", action: { type: "anatomy", val: "intraday" } },
        { label: "1.3 盘前集合竞价 9:15-9:25 图谱", tag: "必学", target: "#anatomyTabs", action: { type: "anatomy", val: "auction" } },
        { label: "1.4 单根 K 线多空解剖图", tag: "图解", target: "#anatomyTabs", action: { type: "anatomy", val: "kline" } }
      ]
    },
    {
      stage: 2,
      ch: "第 2 章",
      duration: "约 12 分钟",
      title: "五大硬核指标与交互动画实验室",
      focus: "重点：爆量比≥10% · 均价乖离 · 逐笔少笔大单 · 多周期共振",
      items: [
        { label: "2.1 盘前竞价/分时/逐笔/量价 6 组硬公式", tag: "指标", target: "#stage-2" },
        { label: "2.2 分时+五档+Level-2 逐笔 5 幕实时动画", tag: "动画", target: "#intradayLab" },
        { label: "2.3 早盘成交额预估 & 死亡换手计算器", tag: "工具", target: "#proCalculators" },
        { label: "2.4 六大成交量柱密码 & K线解码器", tag: "交互", target: "#vpDecoder", action: { type: "vpmode", val: "vp" } },
        { label: "2.5 职业“多周期共振”联动作战图", tag: "高阶", target: "#vpDecoder", action: { type: "vpmode", val: "mtf" } }
      ]
    },
    {
      stage: 3,
      ch: "第 3 章",
      duration: "约 6 分钟",
      title: "四大盘面陷阱与市场情绪模拟器",
      focus: "重点：真假突破 · 假托单出货 · 黄白线劈叉 · 炸板率>40%红灯",
      items: [
        { label: "3.1 四大易混陷阱双栏对照与口诀", tag: "避坑", target: "#stage-3" },
        { label: "3.2 上证黄白线剪刀差 & 情绪温度模拟器", tag: "模拟", target: "#breadthLab" }
      ]
    },
    {
      stage: 4,
      ch: "第 4 章",
      duration: "约 8 分钟",
      title: "四大真实 A 股历史经典战役复盘",
      focus: "重点：东方财富900亿 · 深圳华强16板 · 中际旭创 · 大众交通33%换手",
      items: [
        { label: "4.1 四大看盘流派客观对比", tag: "对比", target: "#stage-4" },
        { label: "4.2 东方财富(300059) 900.38亿天量逃生", tag: "真案", target: "#caseTheatre", action: { type: "case", val: 0 } },
        { label: "4.3 深圳华强(000062) 17天16板弱转强", tag: "真案", target: "#caseTheatre", action: { type: "case", val: 1 } },
        { label: "4.4 中际旭创(300308) 800G趋势回踩MA10", tag: "真案", target: "#caseTheatre", action: { type: "case", val: 2 } },
        { label: "4.5 大众交通(600611) 33.22%死亡换手", tag: "真案", target: "#caseTheatre", action: { type: "case", val: 3 } }
      ]
    },
    {
      stage: 5,
      ch: "第 5 章",
      duration: "约 5 分钟",
      title: "专业选手级实战看盘测验（10 题）",
      focus: "重点：读图辨竞价/均价线/黄白线/逐笔笔数，目标 ≥80 分",
      items: [
        { label: "5.1 10 道含 Canvas 盘面图实战测验", tag: "测验", target: "#quizShell" }
      ]
    },
    {
      stage: 6,
      ch: "第 6 章",
      duration: "约 4 分钟",
      title: "90 天专业训练体系 · 每日 SOP · 风控",
      focus: "重点：全天 6 时段清单 · 单笔止损≤1.5% · 90天刻意练习",
      items: [
        { label: "6.1 每日 6 时段可勾选看盘 SOP 清单", tag: "清单", target: "#sopChecklist" },
        { label: "6.2 专业选手 90 天三阶段养成路线图", tag: "体系", target: "#stage-6" }
      ]
    },
    {
      stage: 7,
      ch: "第 7 章",
      duration: "约 12 分钟",
      title: "中国国债投资与实操全攻略",
      focus: "重点：五大品种 · 利率久期跷跷板 · 周四逆回购 · 24特国01避坑",
      items: [
        { label: "7.1 储蓄/记账式/ETF/逆回购/期货全景表", tag: "全景", target: "#bondTypesTable" },
        { label: "7.2 国债 6 大定价理论（久期/净价/YTM）", tag: "理论", target: "#stage-7" },
        { label: "7.3 利率-价格跷跷板 & 久期波动模拟器", tag: "互动", target: "#bondSeesawLab" },
        { label: "7.4 国债逆回购 4 步实操 & 收益计算器", tag: "实操", target: "#bondRepoLab" },
        { label: "7.5 24特国01 临停避坑 & 股债全天候配置", tag: "真案", target: "#bondCaseBox" }
      ]
    }
  ];

  const cheatSheetItems = [
    { k: "01 · 自上而下铁律", v: "大盘定仓位 → 板块选主线 → K线定位置 → 分时找买点。绝不倒置。" },
    { k: "02 · 集合竞价 9:20 红线", v: "9:15-9:20 可撤单易演戏；9:20-9:25 不可撤单才是真资金；紧盯 9:24:50 尾秒抢筹。" },
    { k: "03 · 开盘爆量比公式", v: "今日竞价额 ÷ 昨日全天成交额：2%-5% 正常，≥10% 强共识爆量，≥20% 超级爆量。" },
    { k: "04 · 早盘全天量能预估", v: "9:35 首5分 ×22｜9:45 首15分 ×8.5｜10:00 首30分 ×3.8｜11:30 午盘 ×1.8。" },
    { k: "05 · 分时均价黄线与乖离", v: "黄线是当日平均成本。远离黄线 >3.5% 不追高；回踩 0%~0.8% 缩量企稳为低吸点；放量跌破反抽不过即逃生。" },
    { k: "06 · Level-2 逐笔“大单少笔”", v: "均笔手数 = 现手÷笔数。如 980手/3笔 = 机构真扫货(B★)；980手/92笔 = 散户拥挤。" },
    { k: "07 · 识破假托单与高委比", v: "买二/买三挂巨单随时可撤；外盘(B)大却不涨 = 隐形压单出货；看成交明细不轻信委比。" },
    { k: "08 · 高量柱底线与缺口", v: "高量阳线最低价即主力成本底线（高量不破后市必火，破底必止损）；突破缺口 3 日不补定强趋势。" },
    { k: "09 · 高位“死亡换手”红线", v: "连涨翻倍高位出现 >30% 换手 + 长上影滞涨（参考东方财富 25.92% / 大众交通 33.22%）= 筹码松动派发。" },
    { k: "10 · 上证黄白线与炸板率", v: "白线权重在上、黄线中小盘跳水 = 赚指数亏钱；全市场炸板率 >40% 或情绪 <30° 果断降仓。" },
    { k: "11 · 多周期共振纪律", v: "日线定趋势(MA10/20向上) + 60分定拐点 + 5分/分时定买点，严禁逆大周期追小周期脉冲。" },
    { k: "12 · 职业仓位与止损上限", v: "单笔最大止损亏损 ≤ 总资金 1.5%；14:48 孤立无板块尾盘直拉 80% 为诱多陷阱，宁可错过不追高。" },
    { k: "13 · 国债价格-利率跷跷板", v: "利率↓ 债价↑，利率↑ 债价↓；公式 ΔP% ≈ -修正久期 × Δ利率(bp)/100，30年长债久期≈19年，切忌把长债当无波动保本品。" },
    { k: "14 · 净价/全价与 YTM 原则", v: "盘面看净价，扣款按全价(=净价+应计利息)；买记账式国债只看真实到期收益率(YTM)，绝不效仿 24特国01 +25% 高溢价追高。" },
    { k: "15 · 国债逆回购实操秘诀", v: "沪204001 / 深131810 统一 1000 元起、选“卖出”；周四 14:30-14:55 卖 1 天期赚 3 天息，次日 9:30 自动回账买股。" },
    { k: "16 · 股债跷跷板全天候思维", v: "盘中盯 10Y/30Y 收益率与 TL 期货判资金风险偏好；弱市配国债 ETF 防守 + 尾盘逆回购吃息，大幅平滑账户回撤。" }
  ];

  function executeDeepLink(targetSelector, action) {
    closeTocDrawer();
    if (action) {
      if (action.type === "anatomy") {
        const tabBtn = document.querySelector(`#anatomyTabs .tab-btn[data-anatomy="${action.val}"]`);
        if (tabBtn) tabBtn.click();
      } else if (action.type === "vpmode") {
        const modeBtn = document.querySelector(`#vpModeTabs .tab-btn[data-vpmode="${action.val}"]`);
        if (modeBtn) modeBtn.click();
      } else if (action.type === "case") {
        const caseBtn = document.querySelector(`#caseTabs .scenario-btn[data-case="${action.val}"]`);
        if (caseBtn) caseBtn.click();
      }
    }
    const target = document.querySelector(targetSelector);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function renderCourseCatalogUI() {
    const grid = document.getElementById("syllabusGrid");
    const outlinePane = document.getElementById("tocOutlinePane");
    const cheatPane = document.getElementById("tocCheatPane");

    if (grid) {
      grid.innerHTML = courseCatalog.map((c) => {
        const mastered = appState.masteredStages.includes(c.stage);
        const visited = appState.visitedStages.includes(c.stage);
        const statusText = mastered ? "✓ 已掌握重点" : (visited ? "学习中" : "待学习");
        return `
          <article class="syllabus-card ${mastered ? "mastered" : ""}">
            <div class="syllabus-card-top">
              <span class="syllabus-ch-badge">${c.ch} · ${c.duration}</span>
              <span class="syllabus-status">${statusText}</span>
            </div>
            <h3>${c.title}</h3>
            <div class="syllabus-focus-line">📌 ${c.focus}</div>
            <ul class="syllabus-sublist">
              ${c.items.map((it, idx) => `
                <li>
                  <button type="button" data-cat-stage="${c.stage}" data-cat-item="${idx}">
                    <span>${it.label}</span>
                    <span class="syllabus-sub-tag">${it.tag}</span>
                  </button>
                </li>`).join("")}
            </ul>
          </article>`;
      }).join("");

      grid.querySelectorAll("button[data-cat-stage]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const st = Number(btn.dataset.catStage);
          const idx = Number(btn.dataset.catItem);
          const ch = courseCatalog.find((x) => x.stage === st);
          const it = ch && ch.items[idx];
          if (it) executeDeepLink(it.target, it.action);
        });
      });
    }

    if (outlinePane) {
      outlinePane.innerHTML = courseCatalog.map((c) => {
        const mastered = appState.masteredStages.includes(c.stage);
        return `
          <div class="toc-chapter-block ${mastered ? "mastered" : ""}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <strong style="font-size:0.86rem;color:var(--accent);">${c.ch} · ${c.title}</strong>
              <span style="font-size:0.7rem;color:${mastered ? "var(--down)" : "var(--text-muted)"};font-weight:700;">${mastered ? "✓ 已掌握" : c.duration}</span>
            </div>
            <div style="font-size:0.74rem;color:var(--avg);margin-bottom:6px;">📌 ${c.focus}</div>
            <ul class="syllabus-sublist">
              ${c.items.map((it, idx) => `
                <li>
                  <button type="button" data-drawer-stage="${c.stage}" data-drawer-item="${idx}">
                    <span>${it.label}</span>
                    <span class="syllabus-sub-tag">${it.tag}</span>
                  </button>
                </li>`).join("")}
            </ul>
          </div>`;
      }).join("");

      outlinePane.querySelectorAll("button[data-drawer-stage]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const st = Number(btn.dataset.drawerStage);
          const idx = Number(btn.dataset.drawerItem);
          const ch = courseCatalog.find((x) => x.stage === st);
          const it = ch && ch.items[idx];
          if (it) executeDeepLink(it.target, it.action);
        });
      });
    }

    if (cheatPane && !cheatPane.dataset.rendered) {
      cheatPane.dataset.rendered = "1";
      cheatPane.innerHTML = cheatSheetItems.map((ci) => `
        <div class="cheatsheet-item">
          <strong class="mono">${ci.k}</strong>
          <span style="color:var(--text-secondary);">${ci.v}</span>
        </div>`).join("");
    }
  }

  function openTocDrawer(defaultTab) {
    const drawer = document.getElementById("tocDrawer");
    const backdrop = document.getElementById("tocBackdrop");
    if (!drawer || !backdrop) return;
    drawer.classList.add("open");
    backdrop.classList.add("open");
    if (defaultTab) switchTocDrawerTab(defaultTab);
  }

  function closeTocDrawer() {
    const drawer = document.getElementById("tocDrawer");
    const backdrop = document.getElementById("tocBackdrop");
    if (drawer) drawer.classList.remove("open");
    if (backdrop) backdrop.classList.remove("open");
  }

  function switchTocDrawerTab(tabName) {
    const outPane = document.getElementById("tocOutlinePane");
    const chPane = document.getElementById("tocCheatPane");
    document.querySelectorAll("#tocDrawerTabs .tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.toctab === tabName);
    });
    if (outPane && chPane) {
      outPane.style.display = tabName === "outline" ? "block" : "none";
      chPane.style.display = tabName === "cheat" ? "block" : "none";
    }
  }

  function initCourseCatalogAndDrawer() {
    renderCourseCatalogUI();
    updateProgressUI();

    const headerBtn = document.getElementById("headerTocBtn");
    const fabBtn = document.getElementById("fabTocBtn");
    const closeBtn = document.getElementById("tocCloseBtn");
    const backdrop = document.getElementById("tocBackdrop");
    const cheatBtn = document.getElementById("openCheatSheetBtn");

    if (headerBtn) headerBtn.addEventListener("click", () => openTocDrawer("outline"));
    if (fabBtn) fabBtn.addEventListener("click", () => openTocDrawer("outline"));
    if (cheatBtn) cheatBtn.addEventListener("click", () => openTocDrawer("cheat"));
    if (closeBtn) closeBtn.addEventListener("click", closeTocDrawer);
    if (backdrop) backdrop.addEventListener("click", closeTocDrawer);

    document.querySelectorAll("#tocDrawerTabs .tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTocDrawerTab(btn.dataset.toctab));
    });

    // 各章“标记本章重点已掌握”按钮
    document.querySelectorAll("[data-master-stage]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const s = Number(btn.dataset.masterStage);
        const idx = appState.masteredStages.indexOf(s);
        if (idx >= 0) appState.masteredStages.splice(idx, 1);
        else appState.masteredStages.push(s);
        saveState();
        renderCourseCatalogUI();
      });
    });

    // ESC 快捷键关闭抽屉
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeTocDrawer();
    });
  }

  /* =====================================================================
     11. 第⑦章：国债利率-价格跷跷板模拟器 + 逆回购计算器 + 24特国01案例图
     ===================================================================== */
  const bondTerms = {
    y2:  { name: "2年期短债", dur: 1.9, conv: 4.5, baseYtm: 1.45, note: "短端国债久期极短、价格几乎免疫利率大幅波动，主要用来替代活期做低波现金管理。" },
    y5:  { name: "5年期中债", dur: 4.6, conv: 24,  baseYtm: 1.75, note: "中期限国债攻守均衡，利率变动 20bp 时价格波动不到 1%，适合作为稳健底仓。" },
    y10: { name: "10年期国债", dur: 8.5, conv: 82,  baseYtm: 2.15, note: "全市场最核心的宏观利率锚！利率下行 20bp 净价约涨 1.7%，兼顾票息与波段弹性。" },
    y30: { name: "30年超长特别国债", dur: 19.2, conv: 430, baseYtm: 2.57, note: "长久期高弹性交易工具！利率变动 ±20bp 即可引发近 ±4% 价格波动（堪比蓝筹股），最适合顺应利率趋势或对冲股市下跌，切忌盲目高位追涨！" }
  };

  let currentBondTerm = "y30";

  function calcBondPricePct(termObj, deltaBp) {
    const dy = deltaBp / 10000; // 1bp = 0.0001
    // 泰勒二阶近似（修正久期 + 正凸性）
    const pct = (-termObj.dur * dy + 0.5 * termObj.conv * dy * dy) * 100;
    return pct;
  }

  function drawBondSeesawCanvas() {
    const canvas = document.getElementById("bondSeesawCanvas");
    const slider = document.getElementById("bondRateSlider");
    if (!canvas || !slider) return;
    const term = bondTerms[currentBondTerm];
    const deltaBp = Number(slider.value);
    const { ctx, width, height } = setupCanvas(canvas, 270);
    const c = getThemeColors();

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 52, padR = 22, padT = 22, padB = 30;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const minP = 88, maxP = 114;
    const xOf = (bp) => padL + ((bp + 50) / 100) * plotW;
    const yOf = (price) => padT + ((maxP - price) / (maxP - minP)) * plotH;

    // 网格与参考线
    ctx.font = "10px monospace";
    [90, 95, 100, 105, 110].forEach((val) => {
      const y = yOf(val);
      ctx.strokeStyle = val === 100 ? c.zeroLine : c.grid;
      if (val === 100) ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(width - padR, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = val > 100 ? c.up : val < 100 ? c.down : c.axisText;
      ctx.textAlign = "right";
      ctx.fillText(val.toFixed(0) + "元", padL - 6, y + 3);
    });

    // 0bp 垂直中轴
    ctx.strokeStyle = c.zeroLine;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(xOf(0), padT); ctx.lineTo(xOf(0), height - padB); ctx.stroke();
    ctx.setLineDash([]);

    // 先用淡线画 2年期作为对照参考
    ctx.beginPath();
    for (let bp = -50; bp <= 50; bp += 2) {
      const p2 = 100 + calcBondPricePct(bondTerms.y2, bp);
      const x = xOf(bp), y = yOf(p2);
      if (bp === -50) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = c.axisText;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 当前所选期限的凸性定价曲线
    ctx.beginPath();
    for (let bp = -50; bp <= 50; bp += 2) {
      const pr = 100 + calcBondPricePct(term, bp);
      const x = xOf(bp), y = yOf(Math.min(maxP, Math.max(minP, pr)));
      if (bp === -50) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // 当前滑块位置脉冲点
    const curPct = calcBondPricePct(term, deltaBp);
    const curPrice = 100 + curPct;
    const cx = xOf(deltaBp);
    const cy = yOf(Math.min(maxP, Math.max(minP, curPrice)));
    const ptCol = curPct >= 0 ? c.up : c.down;

    ctx.strokeStyle = ptCol;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, height - padB); ctx.moveTo(padL, cy); ctx.lineTo(cx, cy); ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = curPct >= 0 ? "rgba(239,68,68,0.28)" : "rgba(16,185,129,0.28)";
    ctx.beginPath(); ctx.arc(cx, cy, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = ptCol;
    ctx.beginPath(); ctx.arc(cx, cy, 5.5, 0, Math.PI * 2); ctx.fill();

    // X 轴标签
    ctx.fillStyle = c.axisText;
    ctx.font = "10px monospace";
    ctx.textAlign = "center";
    [-50, -25, 0, 25, 50].forEach((bp) => {
      ctx.fillText((bp > 0 ? "+" : "") + bp + "bp", xOf(bp), height - 10);
    });
    ctx.textAlign = "right";
    ctx.fillText("虚线=2年期短债对照", width - padR, padT + 12);

    // 同步右侧读数与文字解读
    document.getElementById("bondChartTitle").textContent = `${term.name} · 利率变动与净价映射曲线（含凸性）`;
    const deltaLbl = document.getElementById("bondRateDeltaLbl");
    deltaLbl.textContent = `${deltaBp > 0 ? "+" : ""}${deltaBp} bp（利率${deltaBp < 0 ? "下行" : deltaBp > 0 ? "上行" : "不变"} ${Math.abs(deltaBp / 100).toFixed(2)}%）`;
    deltaLbl.className = "mono " + (deltaBp < 0 ? "text-up" : deltaBp > 0 ? "text-down" : "text-accent");

    const priceEl = document.getElementById("bondSimPrice");
    const pctEl = document.getElementById("bondSimPct");
    const profit10w = Math.round(curPct * 1000);
    priceEl.textContent = curPrice.toFixed(2) + " 元";
    pctEl.textContent = `${curPct >= 0 ? "+" : ""}${curPct.toFixed(2)}% (${profit10w >= 0 ? "+" : ""}${profit10w.toLocaleString()}元)`;
    priceEl.className = "val " + (curPct >= 0 ? "text-up" : "text-down");
    pctEl.className = "val " + (curPct >= 0 ? "text-up" : "text-down");

    const curYtm = Math.max(0.2, term.baseYtm + deltaBp / 100);
    document.getElementById("bondSimYtm").textContent = curYtm.toFixed(2) + "%";
    document.getElementById("bondSimDur").textContent = term.dur.toFixed(1) + " 年";

    const badge = document.getElementById("bondSimBadge");
    if (deltaBp < -5) {
      badge.textContent = "🔥 利率下行 · 国债二级价格上涨";
      badge.className = "signal-badge signal-bull";
    } else if (deltaBp > 5) {
      badge.textContent = "⚠️ 利率上行 · 国债价格回调风险";
      badge.className = "signal-badge signal-bear";
    } else {
      badge.textContent = "⚖️ 利率平稳 · 稳健累积票息";
      badge.className = "signal-badge signal-warn";
    }
    document.getElementById("bondSimNote").textContent = term.note;
  }

  function initBondSeesawLab() {
    document.querySelectorAll("#bondTermTabs .tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#bondTermTabs .tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentBondTerm = btn.dataset.bterm;
        drawBondSeesawCanvas();
      });
    });
    const slider = document.getElementById("bondRateSlider");
    if (slider) slider.addEventListener("input", drawBondSeesawCanvas);
    drawBondSeesawCanvas();
  }

  function initBondRepoCalc() {
    const amtEl = document.getElementById("repoAmount");
    const rateEl = document.getElementById("repoRate");
    const dayEl = document.getElementById("repoDay");
    const tenorEl = document.getElementById("repoTenor");
    if (!amtEl || !rateEl || !dayEl || !tenorEl) return;

    const feeRateMap = { 1: 0.00001, 2: 0.00002, 3: 0.00003, 7: 0.00005 };
    function updateRepo() {
      const amt = Number(amtEl.value);
      const rate = Number(rateEl.value);
      const dayType = dayEl.value;
      const tenor = Number(tenorEl.value);

      document.getElementById("repoAmountVal").textContent = amt.toLocaleString() + " 元";
      document.getElementById("repoRateVal").textContent = rate.toFixed(2) + "%";

      let actualDays = tenor;
      let scheduleText = "";
      if (tenor === 1) {
        if (dayType === "thu") {
          actualDays = 3;
          scheduleText = "★ 黄金节点！周四卖 1 天期计周五+周六+周日共 3 天利息；周五 9:30 开盘前资金自动回账可直接买股票，下周一可提现银行卡。";
        } else if (dayType === "holiday") {
          actualDays = 8;
          scheduleText = "🔥 节前超级羊毛！长假前倒数第 2 个交易日卖 1 天期，资金占用涵盖整个假期（通常 7–9 天），且节前最后一个交易日 9:30 资金即可用于买股！";
        } else if (dayType === "fri") {
          actualDays = 1;
          scheduleText = "⚠️ 注意避坑：周五卖 1 天期只计下周一 1 天利息（周末不计息！），资金下周一可用、周二可取。";
        } else {
          actualDays = 1;
          scheduleText = "常规交易日做 1 天期：次日 9:30 开盘前自动回账可用买股票，后天（T+2）可取现。";
        }
      } else {
        if (dayType === "thu") actualDays = tenor + 2;
        else if (dayType === "holiday") actualDays = tenor + 7;
        scheduleText = `借出 ${tenor} 天期品种（实际占用约 ${actualDays} 个自然日），到期次日 9:30 资金自动回账可用于买股票，T+1 日可转银行卡。`;
      }

      const gross = amt * (rate / 100) * (actualDays / 365);
      const fee = amt * (feeRateMap[tenor] || 0.00001);
      const net = Math.max(0, gross - fee);

      document.getElementById("repoDaysFee").textContent = `${actualDays} 天 · 手续费 ${fee.toFixed(2)} 元`;
      document.getElementById("repoNetProfit").textContent = `+${net.toFixed(2)} 元`;
      document.getElementById("repoScheduleNote").textContent = scheduleText;
    }

    [amtEl, rateEl, dayEl, tenorEl].forEach((el) => {
      el.addEventListener("input", updateRepo);
      el.addEventListener("change", updateRepo);
    });
    updateRepo();
  }

  function drawBondCaseCanvas() {
    const canvas = document.getElementById("bondCaseCanvas");
    if (!canvas) return;
    const { ctx, width, height } = setupCanvas(canvas, 230);
    const c = getThemeColors();

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, width, height);

    const padL = 48, padR = 16, padT = 20, padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const yMin = 98, yMax = 128;
    const xOf = (t) => padL + t * plotW;
    const yOf = (v) => padT + ((yMax - v) / (yMax - yMin)) * plotH;

    // 水平网格
    ctx.font = "10px monospace";
    [100, 108, 113.1, 120, 125].forEach((v) => {
      const y = yOf(v);
      ctx.strokeStyle = v === 100 ? c.zeroLine : c.grid;
      if (v === 100) ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(width - padR, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = v > 100 ? c.up : c.axisText;
      ctx.textAlign = "right";
      ctx.fillText(v.toFixed(1), padL - 5, y + 3);
    });

    // 两次临停灰色封锁带
    ctx.fillStyle = "rgba(148,163,184,0.16)";
    ctx.fillRect(xOf(0.08), padT, xOf(0.24) - xOf(0.08), plotH);
    ctx.fillRect(xOf(0.34), padT, xOf(0.88) - xOf(0.34), plotH);
    ctx.fillStyle = c.axisText;
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("临停①(至10:00)", (xOf(0.08) + xOf(0.24)) / 2, padT + 14);
    ctx.fillText("二次临停②(10:01 直停至 15:27)", (xOf(0.34) + xOf(0.88)) / 2, padT + 14);

    // 价格折线还原
    const pts = [
      [0.00, 100.0], [0.05, 106.0], [0.08, 113.1], [0.24, 113.1],
      [0.29, 119.5], [0.34, 124.999], [0.88, 124.999], [0.93, 109.0], [1.00, 101.3]
    ];
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(p[0]), yOf(p[1])) : ctx.lineTo(xOf(p[0]), yOf(p[1]))));
    ctx.strokeStyle = c.up;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 关键气泡
    [
      { t: 0.08, v: 113.1, txt: "+13.1%首停", col: c.avgLine },
      { t: 0.34, v: 124.999, txt: "124.999元(+25%)", col: c.up },
      { t: 0.96, v: 101.3, txt: "15:27复牌跳水!", col: c.down }
    ].forEach((mk) => {
      const mx = xOf(mk.t), my = yOf(mk.v);
      ctx.fillStyle = mk.col; ctx.beginPath(); ctx.arc(mx, my, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.font = "bold 10px sans-serif";
      const tw = ctx.measureText(mk.txt).width + 10;
      const bx = Math.min(width - padR - tw, Math.max(padL + 2, mx - tw / 2));
      const by = my > padT + 40 ? my - 24 : my + 10;
      ctx.fillStyle = c.labelBg; ctx.strokeStyle = mk.col;
      drawRoundRect(ctx, bx, by, tw, 18, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#f8fafc"; ctx.textAlign = "left";
      ctx.fillText(mk.txt, bx + 5, by + 12.5);
    });

    ctx.fillStyle = c.axisText;
    ctx.font = "10px monospace";
    ctx.textAlign = "left"; ctx.fillText("09:30", padL, height - 8);
    ctx.textAlign = "center"; ctx.fillText("10:00复牌", xOf(0.29), height - 8);
    ctx.textAlign = "right"; ctx.fillText("15:27-15:30", width - padR, height - 8);
  }

  /* =====================================================================
     全局重绘 & 启动入口
     ===================================================================== */
  function redrawAllCanvases() {
    drawIntradayCanvas();
    drawVpCanvas();
    document.querySelectorAll(".audio-stage.open").forEach((stage) => {
      const id = stage.dataset.stageFor;
      const chapters = audioStoryboards[id];
      const canvas = stage.querySelector(".audio-stage-canvas");
      if (chapters && canvas) {
        const ch = chapters[stageSelectedChapter[id] || 0];
        if (ch) drawAudioStoryboardScene(canvas, ch.scene, stageAnimPhase);
      }
    });
    if (document.getElementById("mtfModePanel") && document.getElementById("mtfModePanel").style.display !== "none") {
      drawMtfPanels();
    }
    drawBreadthDashboard();
    if (caseStudies[currentCaseIdx]) {
      drawCaseKline(caseStudies[currentCaseIdx]);
      drawCaseIntraday(caseStudies[currentCaseIdx], caseAnimStep);
    }
    if (quizData[quizIndex] && quizData[quizIndex].visual) {
      drawQuizVisual(quizData[quizIndex].visual);
    }
    drawBondSeesawCanvas();
    drawBondCaseCanvas();
  }

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(redrawAllCanvases, 140);
  });

  document.addEventListener("DOMContentLoaded", () => {
    initNavigationAndTheme();
    initCourseCatalogAndDrawer();
    initAudioGuides();
    initDimCards();
    initAnatomy();
    initIntradayLab();
    initProCalculators();
    initVpDecoder();
    initMtfLab();
    initBreadthSimulator();
    initCaseTheatre();
    initQuiz();
    initSopChecklist();
    initBondSeesawLab();
    initBondRepoCalc();
    drawBondCaseCanvas();
  });
})();
