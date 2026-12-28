import { createRouter, createWebHistory } from "vue-router";
import { clearAuth, getStage, getToken } from "../auth";
import BillSaverView from "../views/BillSaverView.vue";
import CertView from "../views/CertView.vue";
import DeliveryView from "../views/DeliveryView.vue";
import DevelopmentView from "../views/DevelopmentView.vue";
import DiaryDetailView from "../views/DiaryDetailView.vue";
import DiaryFormView from "../views/DiaryFormView.vue";
import DiaryListView from "../views/DiaryListView.vue";
import HomeView from "../views/HomeView.vue";
import LoginView from "../views/LoginView.vue";
import MarketingView from "../views/MarketingView.vue";
import PinView from "../views/PinView.vue";
import ResearchAutoItemView from "../views/ResearchAutoItemView.vue";
import ResearchAutoView from "../views/ResearchAutoView.vue";
import ResearchDocView from "../views/ResearchDocView.vue";
import ResearchView from "../views/ResearchView.vue";
import StockTradingView from "../views/StockTradingView.vue";

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: "/login",
      name: "login",
      component: LoginView,
      meta: { gate: true },
    },
    {
      path: "/pin",
      name: "pin",
      component: PinView,
      meta: { gate: true, requiresLogin: true },
    },
    { path: "/", name: "home", component: HomeView, meta: { requiresReady: true } },
    { path: "/research", name: "research", component: ResearchView, meta: { requiresReady: true } },
    // Before /research/:id so "auto" is not read as a document id.
    {
      path: "/research/auto/items/:id(\\d+)",
      name: "research-auto-item",
      component: ResearchAutoItemView,
      meta: { requiresReady: true },
    },
    {
      path: "/research/auto/:tab(report|items|questions|runs)?",
      name: "research-auto",
      component: ResearchAutoView,
      meta: { requiresReady: true },
    },
    { path: "/research/:id", name: "research-doc", component: ResearchDocView, meta: { requiresReady: true } },
    { path: "/marketing", redirect: "/marketing/youtube" },
    {
      path: "/marketing/:channel(youtube|instagram|blog)",
      name: "marketing",
      component: MarketingView,
      meta: { requiresReady: true },
    },
    {
      path: "/hardware",
      name: "hardware",
      component: DevelopmentView,
      props: {
        title: "하드웨어개발",
        lede: "회로, PCB, 부품, 시제품 진행 상황을 기록합니다.",
        project: "hardware",
        tags: ["전체", "회로·PCB", "부품", "시제품"],
      },
      meta: { requiresReady: true },
    },
    {
      path: "/software",
      name: "software",
      component: DevelopmentView,
      props: {
        title: "소프트웨어개발",
        lede: "펌웨어, 서버, 웹 개발 진행 상황을 기록합니다.",
        project: "software",
        tags: ["전체", "펌웨어", "서버", "웹"],
      },
      meta: { requiresReady: true },
    },
    { path: "/cert", name: "cert", component: CertView, meta: { requiresReady: true } },
    { path: "/translate", redirect: "/cert" },
    { path: "/delivery", name: "delivery", component: DeliveryView, meta: { requiresReady: true } },
    { path: "/billsaver", name: "billsaver", component: BillSaverView, meta: { requiresReady: true } },
    { path: "/stock-trading", name: "stock-trading", component: StockTradingView, meta: { requiresReady: true } },
    { path: "/diary", name: "diary", component: DiaryListView, meta: { requiresReady: true } },
    { path: "/diary/new", name: "diary-new", component: DiaryFormView, meta: { requiresReady: true } },
    { path: "/diary/:id", name: "diary-detail", component: DiaryDetailView, meta: { requiresReady: true } },
    { path: "/diary/:id/edit", name: "diary-edit", component: DiaryFormView, meta: { requiresReady: true } },
  ],
});

router.beforeEach((to) => {
  const token = getToken();
  const stage = getStage();

  if (to.meta.requiresReady) {
    if (!token) return { name: "login" };
    if (stage !== "ready") return { name: "pin" };
  }

  if (to.meta.requiresLogin) {
    if (!token || (stage !== "pin" && stage !== "ready")) {
      clearAuth();
      return { name: "login" };
    }
    if (stage === "ready") return { name: "home" };
  }

  if (to.name === "login" && token && stage === "ready") {
    return { name: "home" };
  }
  if (to.name === "login" && token && stage === "pin") {
    return { name: "pin" };
  }

  return true;
});
