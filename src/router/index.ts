import { createRouter, createWebHashHistory } from 'vue-router'
import { useGameStore } from '@/stores/gameStore'
import { gameSessionActive } from '@/core/gameSession'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('@/features/arrival/ArrivalView.vue') },
    { path: '/overview', name: 'overview', component: () => import('@/views/OverviewView.vue') },
    { path: '/base', name: 'base', component: () => import('@/views/BaseView.vue') },
    { path: '/galaxy', name: 'galaxy', component: () => import('@/views/GalaxyView.vue') },
    { path: '/templates', name: 'templates', component: () => import('@/views/TemplateLibraryView.vue') },
    { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFoundView.vue') }
  ]
})

// 路由守卫：首页是「抵达协议」登录入口，始终可访问；其它页面需要先同意隐私协议
router.beforeEach((to, _from, next) => {
  // 首页：抵达协议登录入口，永远放行
  if (to.path === '/') {
    next()
    return
  }

  const gameStore = useGameStore()

  // 未真正进入游戏（刷新后 / 直接改地址）一律回到登录页，避免绕过入口加载世界
  if (!gameSessionActive.value) {
    next('/')
    return
  }

  // 其余页面：未同意隐私协议则回到首页
  if (!gameStore.player.privacyAgreed) {
    next('/')
    return
  }

  next()
})

export default router
