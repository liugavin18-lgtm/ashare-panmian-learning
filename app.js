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
    audioTick: null
  };

  // 默认持久化状态
  const defaultState = {
    theme: "dark",
    voice: "male",
    voiceRate: 1.0,
    visitedStages: [1],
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
    // 6段浏览(60%) + 4项互动(25%) + 测验完成(15%)
    const stageScore = Math.min(6, appState.visitedStages.length) / 6 * 60;
    const labScore = Math.min(4, appState.completedLabs.length) / 4 * 25;
    const quizScore = appState.bestQuizScore !== null ? 15 : 0;
    const pct = Math.round(stageScore + labScore + quizScore);

    const pctEl = document.getElementById("progressPct");
    const fillEl = document.getElementById("progressMiniFill");
    if (pctEl) pctEl.textContent = pct + "%";
    if (fillEl) fillEl.style.width = pct + "%";

    document.querySelectorAll("#navLinks a").forEach((a) => {
      const s = Number(a.dataset.stage);
      a.classList.toggle("visited", appState.visitedStages.includes(s));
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
     2. 语音导览引擎（优先播神经网络 MP3 双音色 + 进度拖拽 + 语速 + Web Speech 兜底）
     ===================================================================== */
  let activeAudioGuide = null;
  let activeHtmlAudio = null;
  let audioElapsed = 0;
  let audioDuration = 45;
  const VOICE_RATES = [1.0, 1.25, 1.5, 0.85];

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
    if (timers.audioTick) {
      clearInterval(timers.audioTick);
      timers.audioTick = null;
    }
    if (activeHtmlAudio) {
      try {
        activeHtmlAudio.pause();
        activeHtmlAudio.src = "";
      } catch (_) {}
      activeHtmlAudio = null;
    }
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

  function startSpeechFallback(guide, totalSec) {
    const fill = guide.querySelector(".audio-bar-fill");
    const timeEl = guide.querySelector(".audio-time");
    const transcriptEl = guide.querySelector(".audio-transcript");
    const plainText = transcriptEl ? transcriptEl.textContent.trim() : "";

    audioElapsed = 0;
    audioDuration = totalSec;

    if ("speechSynthesis" in window && plainText) {
      try {
        const utter = new SpeechSynthesisUtterance(plainText);
        utter.lang = "zh-CN";
        utter.rate = appState.voiceRate;
        const voices = window.speechSynthesis.getVoices();
        const zhVoice = voices.find((v) => v.lang && v.lang.toLowerCase().includes("zh"));
        if (zhVoice) utter.voice = zhVoice;
        utter.onend = () => {
          if (activeAudioGuide === guide) {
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
      audioElapsed += 0.25 * appState.voiceRate;
      const pct = Math.min(100, (audioElapsed / audioDuration) * 100);
      fill.style.width = pct.toFixed(1) + "%";
      timeEl.textContent = `${formatSec(audioElapsed)} / ${formatSec(audioDuration)}`;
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
    activeAudioGuide = guide;
    playBtn.textContent = "⏸";

    const src = `audio/${id}_${appState.voice}.mp3`;
    const audio = new Audio(src);
    audio.preload = "auto";
    audio.playbackRate = appState.voiceRate;
    activeHtmlAudio = audio;

    let fellBack = false;
    const triggerFallback = () => {
      if (fellBack || activeAudioGuide !== guide) return;
      fellBack = true;
      activeHtmlAudio = null;
      startSpeechFallback(guide, totalSec);
    };

    audio.addEventListener("loadedmetadata", () => {
      if (activeHtmlAudio !== audio) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : totalSec;
      if (typeof seekRatio === "number" && seekRatio > 0 && seekRatio < 1) {
        audio.currentTime = dur * seekRatio;
      }
      timeEl.textContent = `${formatSec(audio.currentTime)} / ${formatSec(dur)}`;
    });

    audio.addEventListener("timeupdate", () => {
      if (activeHtmlAudio !== audio) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : totalSec;
      const pct = Math.min(100, (audio.currentTime / dur) * 100);
      fill.style.width = pct.toFixed(1) + "%";
      timeEl.textContent = `${formatSec(audio.currentTime)} / ${formatSec(dur)}`;
    });

    audio.addEventListener("ended", () => {
      if (activeHtmlAudio !== audio) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : totalSec;
      fill.style.width = "100%";
      timeEl.textContent = `${formatSec(dur)} / ${formatSec(dur)}`;
      stopAllAudioGuides(false);
    });

    audio.addEventListener("error", triggerFallback);

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(triggerFallback);
    }
  }

  function initAudioGuides() {
    const durations = { intro: 45, principle: 50, compare: 48, sop: 46 };
    syncVoiceControlsUI();

    document.querySelectorAll(".audio-guide").forEach((guide) => {
      const id = guide.dataset.audioId;
      const playBtn = guide.querySelector(".audio-play-btn");
      const bar = guide.querySelector(".audio-bar");
      const fill = guide.querySelector(".audio-bar-fill");
      const timeEl = guide.querySelector(".audio-time");
      const toggleBtn = guide.querySelector(".audio-script-toggle");
      const transcriptEl = guide.querySelector(".audio-transcript");
      const totalSec = durations[id] || 45;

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
            const targetDur = durations[targetGuide.dataset.audioId] || 45;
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

      // 点击进度条跳转
      if (bar) {
        bar.addEventListener("click", (e) => {
          const rect = bar.getBoundingClientRect();
          const ratio = Math.min(0.98, Math.max(0, (e.clientX - rect.left) / rect.width));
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
        { idx: 44, text: "9:24 真实资金抢筹", color: "#ef4444" }
      ],
      narrate(f, idx) {
        if (idx < 22) {
          return {
            badge: "9:15-9:20 可撤单区",
            text: "⚠️ 注意看！当前处于 9:15-9:20 可撤单阶段，买一挂出巨量涨停单制造“一字板”假象吸引散户排队，此时切勿轻信！",
            obMode: "fakeBid"
          };
        }
        if (idx < 30) {
          return {
            badge: "9:20 分水岭撤单",
            text: "🚨 9:20 不可撤单红线一到，虚挂涨停大单瞬间撤走！匹配价从 +10% 骤降至 +1.2%，这就是典型的“集合竞价演戏”。",
            obMode: "cancelDrop"
          };
        }
        return {
          badge: "9:20-9:25 真实撮合",
          text: "✅ 9:21 后进入不可撤单区，底部匹配量柱持续递增、匹配价稳步抬升至 +4.2%，这才是真金白银的真实开盘预期！",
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

    // 逐笔成交明细（生成最新 6 条）
    const tapes = [];
    for (let k = 0; k < 6; k++) {
      const isBuy = obMode === "dump" || obMode === "cancelDrop"
        ? (k % 4 === 0)
        : (obMode === "fakeBid" ? (k % 2 === 1) : (k % 4 !== 3));
      const lots = (obMode === "realBuy" || obMode === "limitUp") && k < 2
        ? 680 + ((seed + k * 91) % 620)
        : (obMode === "dump" && k < 2 ? 740 + ((seed + k * 77) % 580) : 35 + ((seed + k * 43) % 260));
      const sec = String((55 - k * 8 + 60) % 60).padStart(2, "0");
      tapes.push({
        time: `${frame.time}:${sec}`,
        price: (p + (isBuy ? 0.01 : -0.01) * (k % 2)).toFixed(2),
        lots,
        isBuy,
        isBig: lots >= 500
      });
    }

    tapeBox.innerHTML = tapes.map((tp) => `
      <div class="tape-item ${tp.isBig ? (tp.isBuy ? "big" : "big-sell") : ""}">
        <span style="color:var(--text-muted);">${tp.time}</span>
        <span class="${tp.isBuy ? "text-up" : "text-down"}">${tp.price}</span>
        <span style="text-align:right;">${tp.lots}手</span>
        <span style="text-align:right;" class="${tp.isBuy ? "text-up" : "text-down"}">${tp.isBuy ? "主买 B" : "主卖 S"}${tp.isBig ? " ★" : ""}</span>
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
     7. 第④段：四大经典案例 K线 + 分时逐帧复盘剧场
     ===================================================================== */
  const caseStudies = [
    {
      title: "案例 1：算力主线核心 · 烂板分歧后的竞价“弱转强”反包",
      subtitle: "教学脱敏案例 · 还原短线资金如何从“昨日分歧”切换为“今日一致”",
      tag: "经典买点教学",
      tagClass: "signal-bull",
      klineNote: "第 11 日分歧烂板 → 第 12 日(高亮)弱转强反包",
      intradayNote: "9:25 竞价爆量高开 → 9:38 换手秒板",
      dim1: "大盘全天成交 1.35 万亿，黄线稳步向上，市场情绪处于上升期（温度 72°）。",
      dim2: "算力板块早盘 4 只个股竞价高开超 4%，板块中军放量走强，形成明确梯队共振。",
      dim3: "昨日高位放量炸板（理应低开），次日却在 9:20 后竞价爆量高开 +4.6%，属于极强“弱转强”。",
      dim4: "开盘回踩 +2.8% 均价黄线迅速被千手主买（B）拉起，仅用 8 分钟爆量吃掉上方压单封死涨停。",
      wrong: "只看昨日分歧烂板觉得“走坏了”，竞价开盘一吓就卖飞；或者错过早盘买点，等到连板高位才去接盘。",
      right: "核心在于“该弱不弱即为强”：昨日烂板本应低开核按钮，9:20 后却真金白银抢筹高开且获板块助攻，回踩黄线企稳即为高胜率切入点。",
      klines: [
        [18.0, 18.4, 17.8, 18.3, 35], [18.3, 18.7, 18.1, 18.6, 40], [18.6, 19.0, 18.4, 18.8, 38],
        [18.8, 19.3, 18.7, 19.2, 46], [19.2, 19.6, 19.0, 19.4, 42], [19.4, 21.3, 19.4, 21.3, 92],
        [21.3, 23.4, 21.0, 23.4, 110], [23.4, 24.5, 22.8, 23.1, 145], [23.1, 24.1, 22.9, 23.8, 86],
        [23.8, 26.2, 23.6, 26.2, 125], [26.2, 28.8, 25.9, 27.0, 168], [28.2, 29.7, 27.8, 29.7, 152]
      ],
      intraday: [4.6, 3.8, 2.9, 3.5, 5.2, 7.1, 8.8, 9.9, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0],
      intradayAvg: [4.6, 4.1, 3.6, 3.6, 4.2, 5.1, 6.2, 7.3, 8.0, 8.5, 8.8, 9.0, 9.2, 9.3, 9.4],
      markers: [
        { i: 0, text: "竞价+4.6%弱转强", color: "#f59e0b" },
        { i: 2, text: "回踩黄线买点", color: "#38bdf8" },
        { i: 8, text: "放量封板", color: "#ef4444" }
      ]
    },
    {
      title: "案例 2：高位连涨股 · 天量滞涨与跌破均价线逃生战",
      subtitle: "教学脱敏案例 · 识别主力派发特征，保住波段利润",
      tag: "经典卖点教学",
      tagClass: "signal-warn",
      klineNote: "连涨 60% 后第 12 日(高亮)放出天量长上影",
      intradayNote: "早盘脉冲冲高 → 10:35 跌破黄线反抽无力",
      dim1: "大盘黄白线出现劈叉，高位题材开始批量炸板（全市场炸板率升至 41%）。",
      dim2: "板块后排跟风股已陆续翻绿大跌，仅剩该核心标的高位硬撑，明显孤立无援。",
      dim3: "半小时换手率即超 15%，分时第二波冲高无法创出有效新高且量能萎缩，随后放量跌破均价黄线。",
      dim4: "卖一反复出现 2000+ 手压单，而买二买三挂托单诱多，绿色主卖单（S）持续向下砸盘。",
      wrong: "因为前几天每天都在大涨，形成“回调就是买点”的惯性思维，跌破均价线不仅不卖反而盲目补仓，导致利润大幅回撤。",
      right: "高位连涨后牢记“卖点看分时跌破黄线+板块掉队”：10:50 反抽黄线不过时果断止盈，完美避开午后及次日的连续下杀。",
      klines: [
        [15.0, 15.8, 14.9, 15.7, 50], [15.7, 16.6, 15.6, 16.5, 62], [16.5, 17.5, 16.4, 17.4, 70],
        [17.4, 18.6, 17.3, 18.5, 78], [18.5, 19.8, 18.4, 19.7, 86], [19.7, 21.1, 19.5, 20.9, 95],
        [20.9, 22.3, 20.6, 22.1, 108], [22.1, 23.5, 21.8, 23.2, 118], [23.2, 24.8, 22.9, 24.5, 130],
        [24.5, 26.2, 24.2, 25.8, 142], [25.8, 27.5, 25.4, 27.1, 155], [27.4, 29.3, 25.6, 26.0, 218]
      ],
      intraday: [1.5, 4.2, 6.8, 5.1, 7.1, 4.4, 2.2, 3.1, 1.4, -0.5, -1.8, -2.6, -3.4, -3.9, -4.1],
      intradayAvg: [1.5, 3.0, 4.5, 4.7, 5.3, 5.0, 4.4, 4.1, 3.5, 2.8, 2.0, 1.2, 0.4, -0.2, -0.6],
      markers: [
        { i: 4, text: "缩量微新高背离", color: "#f59e0b" },
        { i: 6, text: "跌破均价黄线!", color: "#10b981" },
        { i: 7, text: "反抽不过=逃生点", color: "#10b981" }
      ]
    },
    {
      title: "案例 3：情绪冰点末期 · 逆势先锋龙带动板块共振",
      subtitle: "教学脱敏案例 · 读懂情绪冰点到启动的“破冰第一枪”",
      tag: "情绪周期教学",
      tagClass: "signal-bull",
      klineNote: "连续调整 7 日后第 12 日(高亮)倍量反包涨停",
      intradayNote: "大盘冰点低开 → 9:55 率先翻红引爆板块",
      dim1: "前两日市场连续普跌，情绪温度跌至 15° 极度冰点，早盘惯性下杀后恐慌盘出清。",
      dim2: "新能源储能板块原本普跌，但在该标的 9:55 强势翻红冲板后，15 分钟内带动 5 只同板块跟风拉升。",
      dim3: "日线处于 20 日均线强支撑位，当日早盘水下放量承接，翻红瞬间量能放大 2.6 倍，完成深V反转。",
      dim4: "翻红临界点连续出现 5 笔千手以上主动扫货大单（B），瞬间打穿卖一到卖五筹码墙。",
      wrong: "在情绪冰点陷入极度悲观不敢看盘，等次日板块全面高潮、全网热议时再去追高接盘。",
      right: "冰点末期紧盯“谁第一个不跌、谁第一个逆势放量翻红并带动板块”。先锋龙头首次放量站稳零轴并引发板块助攻，就是周期转折锚点。",
      klines: [
        [24.0, 24.2, 23.2, 23.3, 68], [23.3, 23.5, 22.4, 22.5, 62], [22.5, 22.7, 21.8, 22.0, 52],
        [22.0, 22.2, 21.3, 21.4, 44], [21.4, 21.6, 20.8, 21.0, 36], [21.0, 21.2, 20.5, 20.7, 28],
        [20.7, 20.9, 20.3, 20.5, 24], [20.5, 20.7, 20.2, 20.4, 22], [20.4, 20.6, 20.1, 20.3, 20],
        [20.3, 20.5, 20.0, 20.2, 19], [20.2, 20.4, 19.9, 20.1, 21], [19.6, 22.1, 19.3, 22.1, 118]
      ],
      intraday: [-2.4, -3.8, -3.1, -1.2, 0.8, 2.9, 5.4, 7.6, 9.8, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0],
      intradayAvg: [-2.4, -3.1, -3.1, -2.5, -1.6, -0.5, 1.0, 2.5, 4.0, 5.1, 5.9, 6.5, 7.0, 7.4, 7.8],
      markers: [
        { i: 1, text: "冰点恐慌低点", color: "#38bdf8" },
        { i: 4, text: "逆势放量翻红!", color: "#ef4444" },
        { i: 8, text: "带动板块共振封板", color: "#ef4444" }
      ]
    },
    {
      title: "案例 4：14:48 尾盘偷袭直拉 +6% · 次日闷杀避坑复盘",
      subtitle: "教学脱敏案例 · 为什么老手最警惕“无板块的尾盘直线偷袭”",
      tag: "典型陷阱复盘",
      tagClass: "signal-bear",
      klineNote: "全天弱势震荡，尾盘偷袭拉阳，次日(提示)直接低开闷杀",
      intradayNote: "全天水下横盘 → 14:48 突然 3 分钟拉升 6%",
      dim1: "大盘全天缩量阴跌，市场缺乏主线，资金不敢在早盘承接全天抛压。",
      dim2: "同板块其余个股毫无动静，全线绿盘趴着，该股属于绝对的“单兵孤立脉冲”。",
      dim3: "全天 3 小时 45 分钟成交低迷且一直被均价黄线压制，仅在最后 10 分钟用少量资金突然直线拉升做 K 线形态。",
      dim4: "盘口上方卖单稀疏，主力用几笔中单即可拉高 6%，目的就是次日早盘制造“强势股”假象派发给打榜软件追高客。",
      wrong: "14:52 看到涨幅榜突然冲上来，以为“主力尾盘抢筹要出大利好”，冲动追高买入，结果次日竞价直接低开 -5% 闷杀。",
      right: "分辨尾盘真抢筹 vs 偷袭的核心：真抢筹通常伴随板块集体异动、全天承接强且 14:30 开始温和放量走高；14:48 后的孤立直拉 80% 是陷阱！",
      klines: [
        [14.2, 14.5, 14.0, 14.1, 42], [14.1, 14.3, 13.8, 13.9, 38], [13.9, 14.1, 13.6, 13.7, 36],
        [13.7, 13.9, 13.4, 13.6, 34], [13.6, 13.8, 13.3, 13.4, 32], [13.4, 13.6, 13.1, 13.2, 30],
        [13.2, 13.5, 13.0, 13.1, 28], [13.1, 13.3, 12.9, 13.0, 29], [13.0, 13.2, 12.8, 12.9, 27],
        [12.9, 13.1, 12.7, 12.8, 25], [12.8, 13.6, 12.6, 13.5, 58], [12.8, 12.9, 12.1, 12.2, 86]
      ],
      intraday: [-0.8, -1.2, -1.5, -1.4, -1.8, -1.6, -1.9, -1.7, -1.5, -1.4, -1.3, -1.1, 1.2, 4.8, 5.6],
      intradayAvg: [-0.8, -1.0, -1.2, -1.3, -1.4, -1.4, -1.5, -1.5, -1.5, -1.5, -1.5, -1.4, -1.0, -0.2, 0.5],
      markers: [
        { i: 5, text: "全天水下无承接", color: "#94a3b8" },
        { i: 12, text: "14:48 突然偷袭直拉!", color: "#f59e0b" },
        { i: 14, text: "⚠️次日极易低开闷杀", color: "#10b981" }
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

    // 高亮目标教学日（第11或第12根）
    const hlIndex = currentCaseIdx === 3 ? 10 : 11;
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
    ctx.fillText(currentCaseIdx === 3 ? "偷袭日" : "教学日", xOf(hlIndex), height - 5);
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
     8. 第⑤段：8 道带盘面读图的实战看盘测验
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
      q: "观察左侧日 K 线与量能图：某股连续大涨 60% 后，高位放出近半年最大天量，但收盘留下长上影十字星（换手率 28%）。最合理的研判是？",
      visual: "stagCandle",
      caption: "连续大涨后的高位巨量长上影线形态",
      options: [
        "高位放量滞涨，前期获利筹码集中派发，见顶风险极大",
        "低位仙人指路，主升浪刚刚开始",
        "筹码高度锁定，主力一分未卖",
        "地量地价底部信号"
      ],
      answer: 0,
      explain: "位置决定形态性质！连涨 60% 后的“天量长上影 + 极高换手”意味着买盘竭尽、上方抛压汹涌，是典型的见顶预警信号。"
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
      q: "盯五档盘口时，你看到买二、买三突然挂出 5000 手巨额买单（委比飙升至 +75%），但股价不涨反跌，逐笔成交明细不断出现绿色大卖单（S）。这是什么行为？",
      visual: null,
      options: [
        "主力强力护盘，股价马上涨停",
        "典型的“假托单真出货”：用下方大挂单制造安全错觉，实则不断主动砸盘派发",
        "散户自发团结托底",
        "委比只要大于 +50% 就一定会上涨"
      ],
      answer: 1,
      explain: "挂在买盘的大单是被动挂单，随时可撤；决定股价真实方向的不是委比，而是逐笔明细中真金白银成交的主动买盘（B）还是主动卖盘（S）。"
    },
    {
      q: "关于 A 股基础交易规则，以下哪一项表述完全正确？",
      visual: null,
      options: [
        "A股全部板块实行 T+0 交易，且所有股票涨跌幅限制都是 ±10%",
        "A股实行绿涨红跌，主板涨跌幅为 ±20%",
        "A股实行红涨绿跌、股票 T+1 交易；主板常规 ±10%，创业板/科创板 ±20%，北交所 ±30%",
        "集合竞价在每天 9:00-9:30 进行，全程不能撤单"
      ],
      answer: 2,
      explain: "A股采用红涨绿跌、股票 T+1（当日买入次日才能卖出）；常规涨跌幅主板 ±10%（ST ±5%）、创业板/科创板 ±20%、北交所 ±30%；集合竞价为 9:15-9:25（9:20 前可撤单）。"
    },
    {
      q: "建立个人看盘体系时，职业交易员最强调的“自上而下”看盘顺序是？",
      visual: null,
      options: [
        "先盯 1 分钟分时线 → 再看五档委比 → 不管大盘直接满仓",
        "先听小道消息 → 尾盘追高 → 被套就装死",
        "先看大盘与情绪定仓位 → 再看板块梯队选主线 → 接着看 K 线量价定位置 → 最后看分时盘口找买点与止损位",
        "只看单一技术指标金叉即可，无需考虑市场情绪和仓位"
      ],
      answer: 2,
      explain: "自上而下的五维看盘框架（大盘→情绪→板块→位置→分时）能先帮你避开系统性退潮风险，再把资金聚焦到容错率最高的清晰结构中。"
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
     全局重绘 & 启动入口
     ===================================================================== */
  function redrawAllCanvases() {
    drawIntradayCanvas();
    drawVpCanvas();
    drawBreadthDashboard();
    if (caseStudies[currentCaseIdx]) {
      drawCaseKline(caseStudies[currentCaseIdx]);
      drawCaseIntraday(caseStudies[currentCaseIdx], caseAnimStep);
    }
    if (quizData[quizIndex] && quizData[quizIndex].visual) {
      drawQuizVisual(quizData[quizIndex].visual);
    }
  }

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(redrawAllCanvases, 140);
  });

  document.addEventListener("DOMContentLoaded", () => {
    initNavigationAndTheme();
    initAudioGuides();
    initDimCards();
    initAnatomy();
    initIntradayLab();
    initVpDecoder();
    initBreadthSimulator();
    initCaseTheatre();
    initQuiz();
    initSopChecklist();
  });
})();
