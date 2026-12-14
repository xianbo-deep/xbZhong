// .vuepress/client.ts
import { defineClientConfig } from "@vuepress/client";
import "vuepress-theme-hope/presets/shinning-feature-panel.scss";
import "vuepress-theme-hope/presets/left-blog-info.scss";
import "vuepress-theme-hope/presets/bounce-icon.scss";
import CustomBlog from "./layouts/CustomBlog.vue";
import SubscribeForm from "./components/SubscribeForm.vue";
import QrContactCard from "./components/QrContactCard.vue";
import { onMounted } from "vue";
import { useRouter } from "vue-router";

export default defineClientConfig({
  enhance({ app }) {
    app.component("SubscribeForm", SubscribeForm);
    app.component("QrContactCard", QrContactCard);
  },
  layouts: {
    CustomBlog,
  },

  setup() {
    const router = useRouter();

    // =========================
    // Visitor ID + Cookie
    // =========================
    const getVisitorId = () => {
      const key = "blog_visitor_id";
      try {
        let id = localStorage.getItem(key) || "";
        if (!id) {
          id =
            Math.random().toString(36).slice(2) +
            Math.random().toString(36).slice(2);
          localStorage.setItem(key, id);
        }
        return id;
      } catch {
        return (
          Math.random().toString(36).slice(2) +
          Math.random().toString(36).slice(2)
        );
      }
    };

    const ensureVisitorCookie = () => {
      try {
        const vid = getVisitorId();
        // Secure 在 https 下才会生效；你是 https API，所以 OK
        document.cookie = `blog_visitor_id=${encodeURIComponent(
          vid
        )}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`;
      } catch {}
    };

    const readCookie = (name: string) => {
      const m = document.cookie.match(
        new RegExp(`(?:^|;\\s*)${name}=([^;]+)`)
      );
      return m ? decodeURIComponent(m[1]) : "";
    };

    const clearCookie = (name: string) => {
      document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax; Secure`;
    };

    // =========================
    // Collect sender
    // =========================
    const sendCollect = (path: string, status: number, latency: number) => {
      if (typeof window === "undefined") return;

      const data = {
        visitor_id: getVisitorId(),
        path,
        status,
        timestamp: Date.now(),
        latency,
      };

      fetch("https://api.xbzhong.cn/blog/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        keepalive: true,
      }).catch(() => {
        // 避免在页面卸载/移动端 keepalive 场景刷屏
      });
    };

    // =========================
    // De-dup helpers
    // =========================
    const normalizePath = (path: string) => {
      // 统一：去尾 /，去 .html
      const p = (path || "").replace(/\/$/, "").replace(/\.html$/, "");
      return p || "/";
    };

    const normalizeKey = (to: any) => {
      // 以 “路径 + query(可选) ”为统计口径；hash 一律忽略（hash 变化通常不算页面切换）
      const path = normalizePath(to.path);
      const query = to.query ? JSON.stringify(to.query) : "";
      return `${path}?${query}`;
    };

    // 等 2 帧，让渲染/异步组件加载更稳定（避免 afterEach 太早导致 1ms）
    const wait2Frames = () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve())
        )
      );

    // =========================
    // State
    // =========================
    let start = 0;
    let lastKey = "";
    let lastReportAt = 0;

    // VuePress 挂载前已完成首次导航，首屏需要在挂载时单独上报。
    onMounted(() => {
      ensureVisitorCookie();

      const route = router.currentRoute.value;
      lastKey = normalizeKey(route);
      lastReportAt = performance.now();

      const nav = performance.getEntriesByType?.("navigation")?.[0] as
        | PerformanceNavigationTiming
        | undefined;
      // load 事件结束前 duration 可能仍为 0，此时取挂载时的耗时。
      const latency = Math.round(nav?.duration || lastReportAt);

      // 首屏状态码由 Cloudflare Pages Function 写入。
      const pageStatus = readCookie("page_status");
      const status = pageStatus ? Number(pageStatus) : 200;
      if (pageStatus) clearCookie("page_status");
      if (readCookie("page_path")) clearCookie("page_path");

      sendCollect(route.path, Number.isFinite(status) ? status : 200, latency);
    });

    router.beforeEach((to, from) => {
      if (normalizeKey(to) === normalizeKey(from)) return;
      start = performance.now();
    });

    router.afterEach(async (to, from, failure) => {
      if (typeof window === "undefined" || failure) return;

      // 忽略锚点变化、路径规范化和短时间内的重复跳转。
      const key = normalizeKey(to);
      if (key === normalizeKey(from)) return;
      const now = performance.now();
      if (key === lastKey && now - lastReportAt < 300) return;
      lastKey = key;
      lastReportAt = now;

      const startedAt = start;
      await wait2Frames();
      const latency = startedAt ? Math.round(performance.now() - startedAt) : 0;

      // 逻辑 status：路由是否命中（不是 HTTP status，但可用）
      const status = to.matched && to.matched.length > 0 ? 200 : 404;

      sendCollect(to.path, status, latency);
    });
  },
});
