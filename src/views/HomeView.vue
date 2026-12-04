<template>
  <div class="home-shell relative min-h-[100svh] overflow-x-hidden">
    <OrbitalBackdrop :dark="isDark" />

    <!-- 氛围背景 -->
    <div class="home-grid pointer-events-none absolute inset-0" aria-hidden="true" />
    <div class="home-scanlines pointer-events-none absolute inset-0" aria-hidden="true" />

    <div
      ref="heroRef"
      class="hero-zone relative"
      @pointermove="handleHeroPointerMove"
      @pointerleave="resetHeroPointer"
    >
      <div class="home-aurora home-aurora--primary" aria-hidden="true" />
      <div class="home-aurora home-aurora--amber" aria-hidden="true" />

      <main
        class="hero-main relative z-10 mx-auto flex min-h-[100svh] w-full max-w-6xl flex-col justify-start gap-5 px-4 pt-6 pb-16 sm:gap-8 sm:px-6 sm:pt-8 sm:pb-20 lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(400px,0.95fr)] lg:items-center lg:gap-14 lg:pt-12 lg:pb-24"
      >
      <!-- 品牌 / 状态区 -->
      <section class="reveal min-w-0 text-center sm:text-left">
        <div
          class="mb-4 flex items-center justify-center gap-3 text-[10px] font-medium uppercase tracking-[0.28em] text-muted-foreground sm:mb-5 sm:justify-start"
        >
          <span class="relative flex h-2 w-2">
            <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary/40" />
            <span class="relative inline-flex h-2 w-2 rounded-full bg-primary" />
          </span>
          <span>FACTORY / ORBITAL COMMAND</span>
          <span class="hidden h-px w-10 bg-border sm:block" />
          <span class="hidden font-mono text-[9px] tracking-[0.2em] text-muted-foreground/60 sm:inline">SECTOR 7G</span>
        </div>

        <div class="flex items-center gap-4 sm:gap-5">
          <HeroOrbitScene />

          <div class="hero-copy min-w-0">
            <p class="mb-0.5 font-mono text-[9px] uppercase tracking-[0.32em] text-primary sm:mb-1 sm:text-[10px]">
              {{ t('home.terminal') }}
            </p>
            <h1 class="text-balance text-3xl font-black leading-[0.95] tracking-[-0.04em] sm:text-5xl xl:text-6xl">
              <span class="bg-gradient-to-br from-foreground via-foreground to-primary/60 bg-clip-text text-transparent">
                {{ APP_TITLE }}
              </span>
            </h1>
            <p class="mt-1.5 text-xs text-muted-foreground sm:mt-2 sm:text-base">{{ t('home.subtitle') }}</p>
          </div>
        </div>

        <p class="mx-auto mt-5 hidden max-w-xl text-sm leading-relaxed text-muted-foreground lg:mx-0 lg:block lg:text-[15px]">
          {{ t('home.brandTagline') }}
        </p>

        <dl class="mt-5 hidden max-w-xl grid-cols-3 gap-2 lg:grid">
          <div class="telemetry-card">
            <dt class="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              <HardDrive class="h-3 w-3" />
              {{ t('home.localArchive') }}
            </dt>
            <dd class="mt-1.5 truncate text-xs font-medium">
              {{ hasLocalSave ? t('home.archiveDetected') : t('home.archiveNew') }}
            </dd>
          </div>
          <div class="telemetry-card">
            <dt class="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              <Wifi class="h-3 w-3" />
              {{ t('home.networkNode') }}
            </dt>
            <dd class="mt-1.5 truncate text-xs font-medium">
              {{ netStore.enabled ? statusText : t('home.nodeIdle') }}
            </dd>
          </div>
          <div class="telemetry-card">
            <dt class="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              <ShieldCheck class="h-3 w-3" />
              {{ t('home.protocol') }}
            </dt>
            <dd class="mt-1.5 truncate text-xs font-medium">
              {{ gameStore.player.privacyAgreed ? t('home.protocolAgreed') : t('home.protocolPending') }}
            </dd>
          </div>
        </dl>

        <div class="mt-4 flex flex-wrap items-center justify-center gap-2 text-[10px] text-muted-foreground sm:justify-start">
          <span class="status-chip">
            <span
              class="h-1.5 w-1.5 rounded-full"
              :class="netStore.isOnline ? 'bg-emerald-500' : netStore.isBusy ? 'animate-pulse bg-amber-400' : 'bg-muted-foreground/40'"
            />
            {{ netStore.isOnline ? t('online.status.online') : netStore.isBusy ? t('online.status.connecting') : t('online.status.idle') }}
          </span>
          <span class="status-chip">
            <ShieldCheck
              class="h-3 w-3"
              :class="gameStore.player.privacyAgreed ? 'text-emerald-500' : 'text-amber-500'"
            />
            {{ gameStore.player.privacyAgreed ? t('home.protocolAgreed') : t('home.protocolPending') }}
          </span>
        </div>
      </section>

      <!-- 访问终端 -->
      <section class="reveal reveal-delay-1 relative w-full">
        <div class="console-frame relative rounded-2xl">
          <div
            ref="cardRef"
            class="console-card relative overflow-hidden rounded-[15px]"
            @pointermove="handleCardPointerMove"
            @pointerleave="handleCardPointerLeave"
          >
            <div class="console-spotlight" aria-hidden="true" />

            <div v-if="netStore.isBusy" class="absolute inset-x-0 top-0 z-30 h-0.5 overflow-hidden bg-primary/10">
              <div class="console-progress h-full w-1/3 bg-primary" />
            </div>

            <div class="relative z-10 p-4 sm:p-6">
            <div class="flex items-center justify-between gap-3">
              <div
                class="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.24em] text-muted-foreground"
              >
                <span
                  class="h-1.5 w-1.5 rounded-full"
                  :class="netStore.isBusy ? 'animate-pulse bg-amber-400' : netStore.isOnline ? 'bg-emerald-500' : 'bg-muted-foreground/40'"
                />
                ACCESS TERMINAL
              </div>
              <Badge variant="outline" class="gap-1.5 px-2 text-[10px]" :class="statusBadgeClass">
                <span
                  class="h-1.5 w-1.5 rounded-full"
                  :class="netStore.isOnline ? 'bg-emerald-500' : netStore.isBusy ? 'animate-pulse bg-amber-400' : netStore.status === 'error' ? 'bg-destructive' : 'bg-muted-foreground/40'"
                />
                {{ statusText }}
              </Badge>
            </div>

            <!-- 模式切换 -->
            <div
              class="relative mt-5 grid grid-cols-2 rounded-xl border border-border/70 bg-muted/40 p-1"
              role="tablist"
              :aria-label="t('home.accessMode')"
            >
              <span
                class="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-lg bg-primary/10 shadow-sm ring-1 ring-primary/25 transition-transform duration-300 ease-out"
                :class="mode === 'online' ? 'translate-x-full' : ''"
                aria-hidden="true"
              />
              <button
                v-for="tab in modeTabs"
                :id="`mode-tab-${tab.value}`"
                :key="tab.value"
                type="button"
                role="tab"
                class="relative z-10 flex h-9 items-center justify-center gap-2 rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                :class="mode === tab.value ? 'text-primary' : 'text-muted-foreground hover:text-foreground'"
                :aria-selected="mode === tab.value"
                :tabindex="mode === tab.value ? 0 : -1"
                @click="setMode(tab.value)"
                @keydown.left.prevent="setMode('single', true)"
                @keydown.right.prevent="setMode('online', true)"
              >
                <component :is="tab.icon" class="h-3.5 w-3.5" />
                {{ tab.label }}
                <span class="h-1.5 w-1.5 rounded-full" :class="tab.dot" />
              </button>
            </div>

            <Transition name="console-panel" mode="out-in">
              <!-- 单机 -->
              <div v-if="mode === 'single'" key="single" role="tabpanel" aria-labelledby="mode-tab-single" class="mt-5">
                <div class="flex items-start justify-between gap-3">
                  <div class="min-w-0">
                    <h2 class="text-lg font-semibold">{{ t('home.modeSingle') }}</h2>
                    <p class="mt-1 text-xs leading-relaxed text-muted-foreground">{{ t('home.modeSingleDesc') }}</p>
                  </div>
                  <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Rocket class="h-4 w-4" />
                  </span>
                </div>

                <div class="mt-5 flex items-center gap-3 rounded-xl border border-border/70 bg-muted/25 p-3">
                  <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-background text-muted-foreground shadow-sm">
                    <HardDrive class="h-4 w-4" />
                  </span>
                  <div class="min-w-0 flex-1">
                    <div class="font-mono text-[9px] uppercase tracking-[0.18em] text-muted-foreground">
                      {{ t('home.localArchive') }}
                    </div>
                    <div class="mt-0.5 truncate text-sm font-medium">
                      {{ hasLocalSave ? t('home.archiveDetected') : t('home.archiveNew') }}
                    </div>
                  </div>
                  <span class="rounded border px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
                    {{ hasLocalSave ? 'SAVE' : 'NEW' }}
                  </span>
                </div>

                <div
                  v-if="netStore.enabled"
                  class="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300"
                >
                  <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{{ t('home.modeSingleLocked') }}</span>
                </div>

                <Button
                  size="lg"
                  class="primary-action group mt-5 h-11 w-full shadow-lg shadow-primary/10"
                  :disabled="netStore.enabled"
                  @click="enterSinglePlayer"
                >
                  <span class="flex w-full items-center gap-2">
                    <Rocket class="h-4 w-4" />
                    <span>{{ hasLocalSave ? t('home.modeContinue') : t('home.startGame') }}</span>
                    <ArrowRight class="ml-auto h-4 w-4 opacity-60 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Button>
              </div>

              <!-- 联机 -->
              <div v-else key="online" role="tabpanel" aria-labelledby="mode-tab-online" class="mt-5">
                <template v-if="!netStore.enabled">
                  <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <h2 class="text-lg font-semibold">{{ t('online.loginTitle') }}</h2>
                      <p class="mt-1 text-xs leading-relaxed text-muted-foreground">{{ t('home.modeOnlineDesc') }}</p>
                    </div>
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                      <Globe2 class="h-4 w-4" />
                    </span>
                  </div>

                  <form class="mt-5 space-y-4" novalidate @submit.prevent="handleConnect">
                    <!-- 服务器 -->
                    <div class="space-y-1.5">
                      <div class="flex items-center justify-between gap-2">
                        <Label for="home-server" class="text-[11px]">{{ t('online.server') }}</Label>
                        <button
                          type="button"
                          class="rounded text-[10px] font-medium text-primary transition-colors hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                          @click="netStore.serverUrl = defaultUrl"
                        >
                          {{ t('online.useCurrentAddress') }}
                        </button>
                      </div>
                      <div class="relative">
                        <Server class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          id="home-server"
                          v-model="netStore.serverUrl"
                          class="h-10 pl-9 font-mono text-xs"
                          :aria-invalid="serverInvalid"
                          aria-describedby="home-server-hint"
                          placeholder="ws://localhost:25122/ws"
                          inputmode="url"
                          spellcheck="false"
                          autocapitalize="off"
                        />
                      </div>
                      <p
                        id="home-server-hint"
                        class="text-[10px]"
                        :class="serverInvalid ? 'text-destructive' : 'text-muted-foreground'"
                      >
                        {{ t('online.serverFormat') }}
                      </p>
                    </div>

                    <!-- 呼号 -->
                    <div class="space-y-1.5">
                      <Label for="home-name" class="text-[11px]">{{ t('online.name') }}</Label>
                      <div class="relative">
                        <UserRound class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          id="home-name"
                          v-model="netStore.name"
                          class="h-10 pl-9"
                          :aria-invalid="nameInvalid"
                          aria-describedby="home-name-hint"
                          maxlength="24"
                          autocomplete="username"
                          placeholder="Commander"
                        />
                      </div>
                      <p id="home-name-hint" class="text-[10px] text-muted-foreground">{{ t('online.nameHint') }}</p>
                    </div>

                    <!-- 密码 -->
                    <div class="space-y-1.5">
                      <Label for="home-password" class="text-[11px]">{{ t('online.password') }}</Label>
                      <div class="relative">
                        <KeyRound class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          id="home-password"
                          v-model="netStore.password"
                          :type="showPassword ? 'text' : 'password'"
                          class="h-10 pl-9 pr-10"
                          :aria-invalid="passwordInvalid"
                          aria-describedby="home-password-hint"
                          autocomplete="current-password"
                          :placeholder="t('online.passwordHint')"
                        />
                        <button
                          type="button"
                          class="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                          :aria-label="showPassword ? t('online.hidePassword') : t('online.showPassword')"
                          :title="showPassword ? t('online.hidePassword') : t('online.showPassword')"
                          @click="showPassword = !showPassword"
                        >
                          <EyeOff v-if="showPassword" class="h-3.5 w-3.5" />
                          <Eye v-else class="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p
                        id="home-password-hint"
                        class="flex items-start gap-1.5 text-[10px] leading-relaxed"
                        :class="passwordInvalid ? 'text-destructive' : 'text-muted-foreground'"
                      >
                        <ShieldCheck
                          v-if="netStore.tokenUsable && !passwordInvalid"
                          class="mt-0.5 h-3 w-3 shrink-0 text-emerald-500"
                        />
                        <KeyRound v-else class="mt-0.5 h-3 w-3 shrink-0" />
                        <span>
                          {{
                            passwordInvalid
                              ? t('online.passwordHint')
                              : netStore.tokenUsable
                                ? t('online.passwordKeep')
                                : t('online.passwordNew')
                          }}
                        </span>
                      </p>
                    </div>

                    <!-- 错误提示 -->
                    <div
                      v-if="errorText"
                      :key="errorText"
                      role="alert"
                      class="error-banner flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-[11px] leading-relaxed text-destructive"
                    >
                      <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span class="min-w-0 break-words">{{ errorText }}</span>
                    </div>

                    <Button
                      type="submit"
                      size="lg"
                      class="primary-action group h-11 w-full shadow-lg shadow-primary/10"
                      :disabled="netStore.isBusy"
                    >
                      <span class="flex w-full items-center gap-2">
                        <Loader2 v-if="netStore.isBusy" class="h-4 w-4 animate-spin" />
                        <Link2 v-else class="h-4 w-4" />
                        <span>{{ netStore.isBusy ? t('online.connecting') : t('online.connect') }}</span>
                        <ArrowRight class="ml-auto h-4 w-4 opacity-60 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </Button>

                    <div class="space-y-1.5 border-t border-border/60 pt-3 text-[10px] leading-relaxed text-muted-foreground">
                      <p class="flex items-start gap-1.5">
                        <Info class="mt-0.5 h-3 w-3 shrink-0" />
                        <span>{{ t('online.loginHint') }}</span>
                      </p>
                      <p class="flex items-start gap-1.5">
                        <HardDrive class="mt-0.5 h-3 w-3 shrink-0" />
                        <span>{{ t('online.backupHint') }}</span>
                      </p>
                    </div>
                  </form>
                </template>

                <!-- 已启用联机 -->
                <template v-else>
                  <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <h2 class="flex items-center gap-2 text-lg font-semibold">
                        <Loader2 v-if="netStore.isBusy" class="h-4 w-4 animate-spin text-primary" />
                        <Wifi v-else-if="netStore.isOnline" class="h-4 w-4 text-emerald-500" />
                        <WifiOff v-else class="h-4 w-4 text-muted-foreground" />
                        {{ statusText }}
                      </h2>
                      <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {{
                          netStore.isBusy
                            ? t('online.secureConnecting')
                            : netStore.isOnline
                              ? t('online.onlineHint')
                              : t('online.sessionClosed')
                        }}
                      </p>
                    </div>
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                      <Globe2 class="h-4 w-4" />
                    </span>
                  </div>

                  <div class="mt-5 space-y-2 rounded-xl border border-border/70 bg-muted/25 p-3 text-xs">
                    <div class="flex items-center justify-between gap-3">
                      <span class="text-muted-foreground">{{ t('online.player') }}</span>
                      <span class="truncate font-medium">{{ netStore.name || netStore.playerId || '-' }}</span>
                    </div>
                    <div class="flex items-center justify-between gap-3">
                      <span class="text-muted-foreground">{{ t('online.server') }}</span>
                      <span class="truncate font-mono text-[10px]">{{ netStore.serverUrl }}</span>
                    </div>
                    <div v-if="netStore.players.length" class="flex items-center justify-between gap-3">
                      <span class="text-muted-foreground">{{ t('online.players') }}</span>
                      <span class="tabular-nums">{{ netStore.playerCount }} / {{ netStore.totalPlayerCount }}</span>
                    </div>
                  </div>

                  <div
                    v-if="errorText"
                    :key="errorText"
                    role="alert"
                    class="error-banner mt-3 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-[11px] leading-relaxed text-destructive"
                  >
                    <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span class="min-w-0 break-words">{{ errorText }}</span>
                  </div>

                  <div class="mt-5 flex gap-2">
                    <Button
                      size="lg"
                      class="primary-action group h-11 flex-1 shadow-lg shadow-primary/10"
                      :disabled="!netStore.isOnline"
                      @click="enterOnline"
                    >
                      <span class="flex w-full items-center gap-2">
                        <Loader2 v-if="netStore.isBusy" class="h-4 w-4 animate-spin" />
                        <Play v-else class="h-4 w-4" />
                        <span>{{ netStore.isOnline ? t('online.enterGame') : statusText }}</span>
                        <ArrowRight
                          v-if="netStore.isOnline"
                          class="ml-auto h-4 w-4 opacity-60 transition-transform group-hover:translate-x-0.5"
                        />
                      </span>
                    </Button>
                    <Button
                      variant="outline"
                      size="lg"
                      class="h-11 px-3"
                      :title="t('online.disconnect')"
                      :aria-label="t('online.disconnect')"
                      @click="handleDisconnect"
                    >
                      <Power class="h-4 w-4" />
                    </Button>
                  </div>
                </template>
              </div>
            </Transition>

            <!-- 底部 -->
            <div class="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
              <Button
                variant="ghost"
                size="sm"
                class="h-8 px-2 text-[10px] text-muted-foreground hover:text-foreground"
                @click="showPrivacyDialog = true"
              >
                <Shield class="mr-1.5 h-3.5 w-3.5" />
                {{ t('settings.privacyPolicy') }}
              </Button>
              <span class="font-mono text-[9px] uppercase tracking-[0.2em] text-muted-foreground/50">
                LOCAL-FIRST / NO TELEMETRY
              </span>
            </div>
            </div>
          </div>
        </div>
      </section>
      </main>

      <button
        type="button"
        class="scroll-cue absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border/60 bg-card/60 px-3 py-1.5 text-[10px] text-muted-foreground backdrop-blur transition-colors hover:border-primary/40 hover:text-foreground"
        @click="scrollToBriefing"
      >
        <span class="scroll-cue__mouse" aria-hidden="true" />
        <span>{{ t('home.scrollHint') }}</span>
        <ChevronDown class="scroll-cue__chevron h-3.5 w-3.5" />
      </button>
    </div>

    <HomeBriefing />

    <!-- 隐私协议弹窗 -->
    <PrivacyDialog v-model:open="showPrivacyDialog" />

    <!-- 隐私协议同意确认弹窗 -->
    <AlertDialog v-model:open="showAgreementDialog">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t('home.privacyAgreement') }}</AlertDialogTitle>
          <AlertDialogDescription>
            {{ t('home.privacyAgreementDesc') }}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div class="my-4 max-h-48 overflow-y-auto rounded-lg border p-3 text-sm text-muted-foreground">
          <p>{{ t('privacy.sections.introduction.content') }}</p>
          <p class="mt-2">{{ t('privacy.sections.dataCollection.content') }}</p>
          <p class="mt-2">{{ t('privacy.sections.thirdParty.content') }}</p>
        </div>
        <div class="mb-4 flex flex-wrap items-center gap-2">
          <Checkbox id="privacy-agree" v-model="privacyAgreed" />
          <label for="privacy-agree" class="cursor-pointer text-sm">
            {{ t('home.agreeToPrivacy') }}
          </label>
          <Button variant="link" class="h-auto p-0 text-sm" @click.prevent="showPrivacyDialog = true">
            {{ t('home.viewFullPolicy') }}
          </Button>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel @click="privacyAgreed = false">{{ t('common.cancel') }}</AlertDialogCancel>
          <AlertDialogAction class="dialog-primary" :disabled="!privacyAgreed" @click="confirmAgreement">
            {{ t('home.agreeAndStart') }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>

<script setup lang="ts">
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { hasLocalSave, useGameStore } from '@/stores/gameStore'
  import { defaultServerUrl, useNetStore } from '@/stores/netStore'
  import { useI18n } from '@/composables/useI18n'
  import { describeNetError, describeNetStatus } from '@/net/messages'
  import { Button } from '@/components/ui/button'
  import { Badge } from '@/components/ui/badge'
  import { Input } from '@/components/ui/input'
  import { Label } from '@/components/ui/label'
  import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle
  } from '@/components/ui/alert-dialog'
  import { Checkbox } from '@/components/ui/checkbox'
  import {
    AlertTriangle,
    ArrowRight,
    ChevronDown,
    Eye,
    EyeOff,
    Globe2,
    HardDrive,
    Info,
    KeyRound,
    Link2,
    Loader2,
    Play,
    Power,
    Rocket,
    Server,
    Shield,
    ShieldCheck,
    UserRound,
    Wifi,
    WifiOff
  } from 'lucide-vue-next'
  import PrivacyDialog from '@/components/dialogs/PrivacyDialog.vue'
  import OrbitalBackdrop from '@/components/home/OrbitalBackdrop.vue'
  import HeroOrbitScene from '@/components/home/HeroOrbitScene.vue'
  import HomeBriefing from '@/components/home/HomeBriefing.vue'
  import { APP_TITLE } from '@/config/brand'

  type AccessMode = 'single' | 'online'

  const router = useRouter()
  const gameStore = useGameStore()
  const netStore = useNetStore()
  const { t } = useI18n()
  const defaultUrl = defaultServerUrl()
  const isDark = computed(() => gameStore.isDark === 'dark')

  // ------------------------------------------------------------ 3D / 视差 / 光效
  const heroRef = ref<HTMLElement | null>(null)
  const cardRef = ref<HTMLElement | null>(null)
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const hoverCapable =
    typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches
  let pointerRaf = 0
  let scrollRaf = 0
  let tiltRx = 0
  let tiltRy = 0
  let shiftX = 0
  let shiftY = 0

  function handleHeroPointerMove(event: PointerEvent) {
    if (!hoverCapable || reduceMotion || !heroRef.value) return
    const rect = heroRef.value.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const nx = (event.clientX - rect.left) / rect.width - 0.5
    const ny = (event.clientY - rect.top) / rect.height - 0.5
    tiltRx = ny * -7
    tiltRy = nx * 9
    shiftX = nx * 10
    shiftY = ny * 8
    if (pointerRaf) return
    pointerRaf = requestAnimationFrame(() => {
      pointerRaf = 0
      const el = heroRef.value
      if (!el) return
      el.style.setProperty('--hero-rx', `${tiltRx.toFixed(2)}deg`)
      el.style.setProperty('--hero-ry', `${tiltRy.toFixed(2)}deg`)
      el.style.setProperty('--hero-shift-x', `${shiftX.toFixed(2)}px`)
      el.style.setProperty('--hero-shift-y', `${shiftY.toFixed(2)}px`)
    })
  }

  function resetHeroPointer() {
    tiltRx = 0
    tiltRy = 0
    shiftX = 0
    shiftY = 0
    const el = heroRef.value
    if (!el) return
    el.style.setProperty('--hero-rx', '0deg')
    el.style.setProperty('--hero-ry', '0deg')
    el.style.setProperty('--hero-shift-x', '0px')
    el.style.setProperty('--hero-shift-y', '0px')
  }

  function handleCardPointerMove(event: PointerEvent) {
    if (!hoverCapable || reduceMotion || !cardRef.value) return
    const rect = cardRef.value.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    cardRef.value.style.setProperty('--spot-x', `${event.clientX - rect.left}px`)
    cardRef.value.style.setProperty('--spot-y', `${event.clientY - rect.top}px`)
    cardRef.value.style.setProperty('--spot-opacity', '1')
  }

  function handleCardPointerLeave() {
    cardRef.value?.style.setProperty('--spot-opacity', '0')
  }

  function handleScroll() {
    if (scrollRaf) return
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0
      heroRef.value?.style.setProperty('--scroll-shift', `${window.scrollY}px`)
    })
  }

  function scrollToBriefing() {
    document.getElementById('briefing')?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start'
    })
  }

  onMounted(() => {
    if (!reduceMotion) {
      window.addEventListener('scroll', handleScroll, { passive: true })
      handleScroll()
    }
  })

  onBeforeUnmount(() => {
    window.removeEventListener('scroll', handleScroll)
    if (pointerRaf) cancelAnimationFrame(pointerRaf)
    if (scrollRaf) cancelAnimationFrame(scrollRaf)
  })

  const mode = ref<AccessMode>(netStore.enabled ? 'online' : 'single')
  const showPassword = ref(false)

  const showPrivacyDialog = ref(false)
  const showAgreementDialog = ref(false)
  const privacyAgreed = ref(false)
  /** 同意协议后要执行的动作（单机进入 / 联机连接 / 进入已连接的游戏） */
  const pendingAction = ref<'single' | 'online' | 'enter' | null>(null)

  /** 用户在本页发起了联机，登录成功后自动进入游戏 */
  const pendingOnlineEntry = ref(false)

  const statusText = computed(() => describeNetStatus(netStore.status, t))
  const errorText = computed(() => describeNetError(netStore.error, t, netStore.serverUrl))

  const statusBadgeClass = computed(() => {
    if (netStore.status === 'online') return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    if (netStore.status === 'error') return 'border-destructive/40 bg-destructive/10 text-destructive'
    if (netStore.isBusy) return 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
    return 'text-muted-foreground'
  })

  const serverInvalid = computed(
    () => netStore.error === 'invalid_url' || netStore.error === 'connection_failed'
  )
  const nameInvalid = computed(() => netStore.error === 'auth:name_taken')
  const passwordInvalid = computed(
    () => netStore.error === 'auth:password_required' || netStore.error === 'auth:wrong_password'
  )

  const modeTabs = computed(() => [
    {
      value: 'single' as const,
      label: t('home.modeSingle'),
      icon: Rocket,
      dot: hasLocalSave.value ? 'bg-emerald-500' : 'bg-amber-400'
    },
    {
      value: 'online' as const,
      label: t('home.modeOnline'),
      icon: Globe2,
      dot: netStore.isOnline
        ? 'bg-emerald-500'
        : netStore.isBusy
          ? 'bg-amber-400 animate-pulse'
          : netStore.status === 'error'
            ? 'bg-destructive'
            : 'bg-muted-foreground/40'
    }
  ])

  watch(
    () => netStore.enabled,
    enabled => {
      if (enabled) mode.value = 'online'
    }
  )

  watch(mode, value => {
    if (value === 'single') showPassword.value = false
  })

  // 用户修改输入时清掉对应的字段级错误，服务端错误保留到下次提交
  watch(
    () => netStore.serverUrl,
    () => {
      if (serverInvalid.value) netStore.error = ''
    }
  )
  watch(
    () => netStore.name,
    () => {
      if (nameInvalid.value) netStore.error = ''
    }
  )
  watch(
    () => netStore.password,
    () => {
      if (passwordInvalid.value) netStore.error = ''
    }
  )

  function setMode(next: AccessMode, focus = false) {
    mode.value = next
    if (focus) {
      void nextTick(() => document.getElementById(`mode-tab-${next}`)?.focus())
    }
  }

  function focusField(id: string) {
    void nextTick(() => document.getElementById(id)?.focus())
  }

  /** 同意隐私协议后的统一入口 */
  const requireAgreement = (action: 'single' | 'online' | 'enter'): boolean => {
    if (gameStore.player.privacyAgreed) return true
    pendingAction.value = action
    showAgreementDialog.value = true
    return false
  }

  const confirmAgreement = () => {
    if (!privacyAgreed.value) return
    gameStore.player.privacyAgreed = true
    showAgreementDialog.value = false
    const action = pendingAction.value
    pendingAction.value = null
    if (action === 'single') markLocalGameStarted()
    if (action === 'single' || action === 'enter') {
      router.push('/overview')
    } else if (action === 'online') {
      startOnline()
    }
    privacyAgreed.value = false
  }

  const markLocalGameStarted = () => {
    gameStore.isUnstartedLocalGame = false
    hasLocalSave.value = true
  }

  const enterSinglePlayer = () => {
    if (requireAgreement('single')) {
      markLocalGameStarted()
      router.push('/overview')
    }
  }

  const handleConnect = () => {
    if (netStore.isBusy) return
    const url = netStore.serverUrl.trim()
    if (!url || !/^wss?:\/\//.test(url)) {
      netStore.error = 'invalid_url'
      focusField('home-server')
      return
    }
    if (!netStore.tokenUsable && netStore.password.trim().length < 4) {
      netStore.error = 'auth:password_required'
      focusField('home-password')
      return
    }
    if (!requireAgreement('online')) return
    startOnline()
  }

  const startOnline = () => {
    netStore.error = ''
    pendingOnlineEntry.value = true
    netStore.connect()
  }

  const enterOnline = () => {
    if (!netStore.isOnline) return
    // 自动恢复联机时可能没走过登录表单，这里补上隐私协议检查，
    // 否则路由守卫会静默把 /overview 重定向回 /，表现为按钮没反应。
    if (!requireAgreement('enter')) return
    router.push('/overview')
  }

  const handleDisconnect = () => {
    pendingOnlineEntry.value = false
    netStore.disconnect()
  }

  // 登录成功后自动进入游戏（仅限本页发起的连接）
  watch(
    () => netStore.status,
    status => {
      if (status === 'online' && pendingOnlineEntry.value) {
        pendingOnlineEntry.value = false
        router.push('/overview')
      }
      if (status === 'error' || status === 'idle') {
        pendingOnlineEntry.value = false
      }
    }
  )
</script>

<style scoped>
  .home-shell {
    background:
      radial-gradient(1100px 720px at 12% 6%, color-mix(in oklab, var(--primary) 11%, transparent), transparent 62%),
      radial-gradient(900px 620px at 92% 92%, color-mix(in oklab, #f7bb83 13%, transparent), transparent 58%),
      var(--background);
  }

  .home-grid {
    background-image:
      linear-gradient(to right, color-mix(in oklab, var(--border) 60%, transparent) 1px, transparent 1px),
      linear-gradient(to bottom, color-mix(in oklab, var(--border) 60%, transparent) 1px, transparent 1px);
    background-size: 52px 52px;
    -webkit-mask-image: radial-gradient(ellipse 75% 70% at 50% 45%, #000 20%, transparent 78%);
    mask-image: radial-gradient(ellipse 75% 70% at 50% 45%, #000 20%, transparent 78%);
    opacity: 0.6;
  }

  .home-scanlines {
    background: repeating-linear-gradient(
      to bottom,
      transparent 0 3px,
      color-mix(in oklab, var(--foreground) 4%, transparent) 3px 4px
    );
    -webkit-mask-image: radial-gradient(ellipse 70% 65% at 50% 50%, #000, transparent 80%);
    mask-image: radial-gradient(ellipse 70% 65% at 50% 50%, #000, transparent 80%);
    opacity: 0.35;
  }

  .telemetry-card {
    min-width: 0;
    padding: 0.625rem 0.75rem;
    border: 1px solid color-mix(in oklab, var(--border) 75%, transparent);
    border-radius: calc(var(--radius) + 2px);
    background: color-mix(in oklab, var(--card) 55%, transparent);
  }

  .status-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.25rem 0.625rem;
    border: 1px solid color-mix(in oklab, var(--border) 70%, transparent);
    border-radius: 9999px;
    background: color-mix(in oklab, var(--card) 45%, transparent);
  }

  .hero-zone {
    isolation: isolate;
  }

  .home-aurora {
    position: absolute;
    border-radius: 9999px;
    pointer-events: none;
    filter: blur(70px);
    opacity: 0.55;
    will-change: transform;
  }

  .home-aurora--primary {
    top: -18%;
    left: -12%;
    width: 34rem;
    height: 34rem;
    background: color-mix(in oklab, var(--primary) 20%, transparent);
    animation: aurora-drift 18s ease-in-out infinite alternate;
  }

  .home-aurora--amber {
    right: -10%;
    bottom: 2%;
    width: 26rem;
    height: 26rem;
    background: color-mix(in oklab, #f7bb83 16%, transparent);
    animation: aurora-drift 24s ease-in-out -6s infinite alternate-reverse;
  }

  .hero-copy {
    transform: translate3d(var(--hero-shift-x, 0px), var(--hero-shift-y, 0px), 0);
    transition: transform 0.3s ease-out;
  }

  .scroll-cue {
    box-shadow: 0 12px 30px -22px color-mix(in oklab, var(--primary) 55%, transparent);
  }

  .scroll-cue__mouse {
    position: relative;
    display: inline-block;
    width: 14px;
    height: 22px;
    border: 1px solid color-mix(in oklab, var(--muted-foreground) 55%, transparent);
    border-radius: 9999px;
  }

  .scroll-cue__mouse::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 4px;
    width: 2px;
    height: 4px;
    margin-left: -1px;
    border-radius: 9999px;
    background: currentColor;
    animation: cue-wheel 1.8s ease-in-out infinite;
  }

  .scroll-cue__chevron {
    animation: cue-chevron 2.4s ease-in-out infinite;
  }

  .console-frame {
    position: relative;
    padding: 1px;
    overflow: hidden;
    border-radius: 1rem;
    background: var(--card);
    box-shadow:
      0 38px 90px -38px color-mix(in oklab, var(--primary) 45%, transparent),
      0 2px 0 0 color-mix(in oklab, var(--foreground) 3%, transparent);
    isolation: isolate;
  }

  .console-frame::before {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 160%;
    aspect-ratio: 1;
    transform: translate(-50%, -50%);
    background: conic-gradient(
      from 0deg,
      transparent 0deg 250deg,
      color-mix(in oklab, var(--primary) 55%, transparent) 292deg,
      color-mix(in oklab, #f7bb83 42%, transparent) 316deg,
      transparent 340deg 360deg
    );
    animation: frame-spin 16s linear infinite;
    opacity: 0.75;
    pointer-events: none;
  }

  .console-card {
    position: relative;
    z-index: 1;
    border: 1px solid color-mix(in oklab, var(--border) 85%, transparent);
    border-radius: 15px;
    background:
      linear-gradient(
        180deg,
        color-mix(in oklab, var(--card) 96%, white 4%),
        color-mix(in oklab, var(--card) 92%, transparent)
      );
    box-shadow: inset 0 1px 0 color-mix(in oklab, var(--foreground) 5%, transparent);
    backdrop-filter: blur(20px);
  }

  .console-card::before {
    content: '';
    position: absolute;
    inset: 0 0 auto 0;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in oklab, var(--primary) 55%, transparent),
      transparent
    );
    opacity: 0.7;
  }

  .console-spotlight {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    opacity: var(--spot-opacity, 0);
    background: radial-gradient(
      420px circle at var(--spot-x, 50%) var(--spot-y, 0%),
      color-mix(in oklab, var(--primary) 14%, transparent),
      transparent 46%
    );
    transition: opacity 0.3s ease;
  }

  .console-card .primary-action {
    color: var(--primary-foreground);
  }

  :global(.dark .console-card .primary-action) {
    color: #0b1220;
  }

  :global(.dark .dialog-primary) {
    color: #0b1220;
  }

  .console-progress {
    animation: console-progress 1.1s ease-in-out infinite;
  }

  .error-banner {
    animation: error-in 0.24s ease-out both;
  }

  .reveal {
    animation: reveal 0.65s cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .reveal-delay-1 {
    animation-delay: 0.1s;
  }

  .console-panel-enter-active,
  .console-panel-leave-active {
    transition:
      opacity 0.18s ease,
      transform 0.18s ease;
  }

  .console-panel-enter-from {
    opacity: 0;
    transform: translateY(6px);
  }

  .console-panel-leave-to {
    opacity: 0;
    transform: translateY(-4px);
  }

  @keyframes reveal {
    from {
      opacity: 0;
      transform: translateY(14px);
    }

    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes frame-spin {
    to {
      transform: translate(-50%, -50%) rotate(360deg);
    }
  }

  @keyframes aurora-drift {
    from {
      transform: translate3d(-3%, -2%, 0) scale(1);
    }

    to {
      transform: translate3d(4%, 3%, 0) scale(1.12);
    }
  }

  @keyframes cue-wheel {
    0%,
    100% {
      opacity: 0.35;
      transform: translateY(0);
    }

    50% {
      opacity: 1;
      transform: translateY(5px);
    }
  }

  @keyframes cue-chevron {
    0%,
    100% {
      opacity: 0.55;
      transform: translateY(0);
    }

    50% {
      opacity: 1;
      transform: translateY(3px);
    }
  }

  @keyframes console-progress {
    0% {
      transform: translateX(-120%);
    }

    100% {
      transform: translateX(420%);
    }
  }

  @keyframes error-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }

    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (max-width: 639px) {
    .home-aurora {
      filter: blur(48px);
      opacity: 0.42;
    }

    .home-aurora--primary {
      top: -10%;
      left: -28%;
      width: 22rem;
      height: 22rem;
    }

    .home-aurora--amber {
      right: -22%;
      width: 18rem;
      height: 18rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .reveal,
    .reveal-delay-1,
    .home-aurora,
    .scroll-cue__chevron,
    .scroll-cue__mouse::after,
    .console-progress,
    .error-banner {
      animation: none !important;
    }

    .console-frame::before {
      animation: none;
    }

    .hero-copy {
      transition: none;
    }

    .console-panel-enter-active,
    .console-panel-leave-active {
      transition: none;
    }
  }
</style>
