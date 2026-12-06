<template>
  <div class="home-shell relative flex min-h-full flex-col overflow-x-hidden">
    <OrbitalBackdrop :dark="isDark" />

    <!-- 氛围背景 -->
    <div class="home-grid pointer-events-none absolute inset-0" aria-hidden="true" />
    <div class="home-scanlines pointer-events-none absolute inset-0" aria-hidden="true" />

    <div
      ref="heroRef"
      class="hero-zone relative flex flex-1 flex-col"
      @pointermove="handleHeroPointerMove"
      @pointerleave="resetHeroPointer"
    >
      <div class="home-aurora home-aurora--primary" aria-hidden="true" />
      <div class="home-aurora home-aurora--amber" aria-hidden="true" />

      <main
        class="hero-main relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-start gap-5 px-4 py-6 sm:gap-8 sm:px-6 sm:py-8 lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(400px,0.95fr)] lg:items-center lg:gap-14 lg:py-6"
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
          <span class="hidden font-mono text-[10px] tracking-[0.2em] text-muted-foreground sm:inline">SECTOR 7G</span>
        </div>

        <div class="flex items-center gap-4 sm:gap-5">
          <HeroOrbitScene />

          <div class="hero-copy min-w-0">
            <p class="mb-0.5 font-mono text-[10px] uppercase tracking-[0.32em] text-primary sm:mb-1">
              {{ t('home.terminal') }}
            </p>
            <h1 class="text-balance text-3xl font-black leading-[0.95] tracking-[-0.04em] sm:text-5xl xl:text-6xl">
              <span class="bg-gradient-to-br from-foreground via-foreground to-primary/80 bg-clip-text text-transparent">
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
              :class="netStore.isOnline ? 'bg-[var(--success)]' : netStore.isBusy ? 'animate-pulse bg-[var(--warn)]' : 'bg-muted-foreground/40'"
            />
            {{ netStore.isOnline ? t('online.status.online') : netStore.isBusy ? t('online.status.connecting') : t('online.status.idle') }}
          </span>
          <span class="status-chip">
            <ShieldCheck
              class="h-3 w-3"
              :class="gameStore.player.privacyAgreed ? 'text-[var(--success)]' : 'text-[var(--warn)]'"
            />
            {{ gameStore.player.privacyAgreed ? t('home.protocolAgreed') : t('home.protocolPending') }}
          </span>
        </div>
      </section>

      <!-- 访问终端 -->
      <section class="reveal reveal-delay-1 relative w-full">
        <div class="login-console console-frame relative rounded-2xl">
          <div
            ref="cardRef"
            class="login-card console-card relative overflow-hidden rounded-[15px]"
            @pointermove="handleCardPointerMove"
            @pointerleave="handleCardPointerLeave"
          >
            <div class="console-spotlight" aria-hidden="true" />

            <div v-if="netStore.isBusy" class="absolute inset-x-0 top-0 z-30 h-0.5 overflow-hidden bg-primary/10">
              <div class="console-progress h-full w-1/3 bg-primary" />
            </div>

            <div class="login-card-inner relative z-10 p-4 sm:p-5">
            <div class="flex items-center justify-between gap-3">
              <div
                class="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.24em] text-muted-foreground"
              >
                <span
                  class="h-1.5 w-1.5 rounded-full"
                  :class="netStore.isBusy ? 'animate-pulse bg-[var(--warn)]' : netStore.isOnline ? 'bg-[var(--success)]' : 'bg-muted-foreground/40'"
                />
                ACCESS TERMINAL
              </div>
              <Badge variant="outline" class="gap-1.5 px-2 text-[10px]" :class="statusBadgeClass">
                <span
                  class="h-1.5 w-1.5 rounded-full"
                  :class="netStore.isOnline ? 'bg-[var(--success)]' : netStore.isBusy ? 'animate-pulse bg-[var(--warn)]' : netStore.status === 'error' ? 'bg-destructive' : 'bg-muted-foreground/40'"
                />
                {{ statusText }}
              </Badge>
            </div>

            <!-- 模式切换 -->
            <div
              class="relative mt-4 grid grid-cols-2 rounded-xl border border-border/70 bg-muted/40 p-1"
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
              <div v-if="mode === 'single'" key="single" role="tabpanel" aria-labelledby="mode-tab-single" class="login-panel">
                <div class="login-panel-head flex items-start justify-between gap-3">
                  <div class="min-w-0">
                    <h2 class="text-lg font-semibold">{{ t('home.modeSingle') }}</h2>
                    <p class="mt-1 text-xs leading-relaxed text-muted-foreground">{{ t('home.modeSingleDesc') }}</p>
                  </div>
                  <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Rocket class="h-4 w-4" />
                  </span>
                </div>

                <div class="login-panel-main">
                  <div class="mt-5 flex items-center gap-3 rounded-xl border border-border/70 bg-muted/25 p-3">
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-background text-muted-foreground shadow-sm">
                      <HardDrive class="h-4 w-4" />
                    </span>
                    <div class="min-w-0 flex-1">
                      <div class="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                        {{ t('home.localArchive') }}
                      </div>
                      <div class="mt-0.5 truncate text-sm font-medium">
                        {{ hasLocalSave ? t('home.archiveDetected') : t('home.archiveNew') }}
                      </div>
                    </div>
                    <span class="rounded border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {{ hasLocalSave ? 'SAVE' : 'NEW' }}
                    </span>
                  </div>

                  <div
                    v-if="netStore.enabled"
                    class="mt-3 flex items-start gap-2 rounded-lg border border-[var(--warn)]/30 bg-[var(--warn)]/10 px-3 py-2 text-[11px] leading-relaxed text-[var(--warn)]"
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
              </div>

              <!-- 联机 -->
              <div v-else key="online" role="tabpanel" aria-labelledby="mode-tab-online" class="login-panel">
                <template v-if="!netStore.enabled">
                  <div class="login-panel-head flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <h2 class="text-lg font-semibold">{{ t('online.loginTitle') }}</h2>
                      <p class="mt-1 text-xs leading-relaxed text-muted-foreground">{{ t('home.modeOnlineDesc') }}</p>
                    </div>
                    <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                      <Globe2 class="h-4 w-4" />
                    </span>
                  </div>

                  <div class="login-panel-main">
                    <form class="mt-4 space-y-3" novalidate @submit.prevent="handleConnect">
                      <!-- 服务器 -->
                      <div class="space-y-1.5">
                        <div class="flex items-center justify-between gap-2">
                          <Label for="home-server" class="text-[11px]">{{ t('online.server') }}</Label>
                          <button
                            type="button"
                            class="rounded text-[10px] font-medium text-primary transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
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
                            class="h-9 pl-9 font-mono text-xs"
                            :aria-invalid="serverInvalid"
                            :aria-describedby="serverInvalid ? 'home-server-hint' : undefined"
                            placeholder="ws://localhost:25122/ws"
                            inputmode="url"
                            spellcheck="false"
                            autocapitalize="off"
                          />
                        </div>
                        <p v-if="serverInvalid" id="home-server-hint" class="text-[10px] text-destructive">
                          {{ t('online.serverFormat') }}
                        </p>
                      </div>

                      <!-- 呼号 / 密码 -->
                      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div class="space-y-1.5">
                          <Label for="home-name" class="text-[11px]">{{ t('online.name') }}</Label>
                          <div class="relative">
                            <UserRound class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <Input
                              id="home-name"
                              v-model="netStore.name"
                              class="h-9 pl-9"
                              :aria-invalid="nameInvalid"
                              maxlength="24"
                              autocomplete="username"
                              placeholder="Commander"
                            />
                          </div>
                        </div>
                        <div class="space-y-1.5">
                          <Label for="home-password" class="text-[11px]">{{ t('online.password') }}</Label>
                          <div class="relative">
                            <KeyRound class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <Input
                              id="home-password"
                              v-model="netStore.password"
                              :type="showPassword ? 'text' : 'password'"
                              class="h-9 pl-9 pr-9"
                              :aria-invalid="passwordInvalid"
                              aria-describedby="home-password-hint"
                              autocomplete="current-password"
                              :placeholder="t('online.passwordHint')"
                            />
                            <button
                              type="button"
                              class="absolute right-1 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                              :aria-label="showPassword ? t('online.hidePassword') : t('online.showPassword')"
                              :title="showPassword ? t('online.hidePassword') : t('online.showPassword')"
                              @click="showPassword = !showPassword"
                            >
                              <EyeOff v-if="showPassword" class="h-3.5 w-3.5" />
                              <Eye v-else class="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>

                      <!-- 密码提示 -->
                      <p
                        id="home-password-hint"
                        class="flex items-start gap-1.5 text-[10px] leading-relaxed"
                        :class="passwordInvalid ? 'text-destructive' : 'text-muted-foreground'"
                      >
                        <ShieldCheck
                          v-if="netStore.tokenUsable && !passwordInvalid"
                          class="mt-0.5 h-3 w-3 shrink-0 text-[var(--success)]"
                        />
                        <KeyRound v-else class="mt-0.5 h-3 w-3 shrink-0" />
                        <span>
                          {{
                            passwordInvalid
                              ? t('online.passwordHint')
                              : netStore.tokenUsable
                                ? t('online.passwordKeep')
                                : netStore.accountKnown
                                  ? t('online.passwordKnown')
                                  : t('online.passwordNew')
                          }}
                        </span>
                      </p>

                      <div
                        v-if="netStore.serverInfo"
                        class="rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-[10px] leading-relaxed text-muted-foreground"
                      >
                        <div v-if="netStore.serverInfo.motd" class="mb-1.5 text-foreground">
                          “{{ netStore.serverInfo.motd }}”
                        </div>
                        <div class="flex flex-wrap items-center gap-1.5">
                          <span
                            class="rounded border px-1.5 py-0.5"
                            :class="netStore.serverInfo.registrationMode === 'open'
                              ? 'border-[var(--success)]/40 bg-[var(--success)]/10 text-[var(--success)]'
                              : 'border-[var(--warn)]/40 bg-[var(--warn)]/10 text-[var(--warn)]'"
                          >
                            {{ netStore.serverInfo.registrationMode === 'open' ? t('online.registrationOpen') : t('online.registrationClosed') }}
                          </span>
                          <span>{{ t('online.serverPlayers', { online: netStore.serverInfo.online, players: netStore.serverInfo.players }) }}</span>
                          <span class="opacity-70">{{ t('online.devicePolicy') }}</span>
                        </div>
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
                    </form>
                  </div>
                </template>

                <!-- 已启用联机 -->
                <template v-else>
                  <div class="login-panel-head flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <h2 class="flex items-center gap-2 text-lg font-semibold">
                        <Loader2 v-if="netStore.isBusy" class="h-4 w-4 animate-spin text-primary" />
                        <Wifi v-else-if="netStore.isOnline" class="h-4 w-4 text-[var(--success)]" />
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

                  <div class="login-panel-main">
                    <div class="mt-5 space-y-2 rounded-xl border border-border/70 bg-muted/25 p-3 text-xs">
                      <div class="flex items-center justify-between gap-3">
                        <span class="text-muted-foreground">{{ t('online.player') }}</span>
                        <span class="truncate font-medium">{{ netStore.account?.name || netStore.name || netStore.playerId || '-' }}</span>
                      </div>
                      <div v-if="netStore.accountId" class="flex items-center justify-between gap-3">
                        <span class="text-muted-foreground">{{ t('online.account.accountId') }}</span>
                        <span class="truncate font-mono text-[10px]">{{ netStore.accountId }}</span>
                      </div>
                      <div class="flex items-center justify-between gap-3">
                        <span class="text-muted-foreground">{{ t('online.server') }}</span>
                        <span class="truncate font-mono text-[10px]">{{ netStore.serverUrl }}</span>
                      </div>
                      <div v-if="netStore.account" class="flex items-center justify-between gap-3">
                        <span class="text-muted-foreground">{{ t('online.account.devices') }}</span>
                        <span class="tabular-nums">{{ netStore.account.devices.length }}</span>
                      </div>
                      <div v-if="netStore.players.length" class="flex items-center justify-between gap-3">
                        <span class="text-muted-foreground">{{ t('online.players') }}</span>
                        <span class="tabular-nums">{{ netStore.playerCount }} / {{ netStore.totalPlayerCount }}</span>
                      </div>
                    </div>

                    <div v-if="netStore.deviceReplaced" class="mt-3 rounded-lg border border-[var(--warn)]/40 bg-[var(--warn)]/10 px-3 py-2 text-[11px] leading-relaxed text-[var(--warn)]">
                      设备上限已满，旧设备「{{ netStore.deviceReplaced.label }}」已被自动解绑。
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
                        :title="t('online.moveToAccount')"
                        :aria-label="t('online.moveToAccount')"
                        @click="openAccountSettings"
                      >
                        <ShieldCheck class="h-4 w-4" />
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
                  </div>
                </template>
              </div>
            </Transition>

            <!-- 底部 -->
            <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
              <Button
                variant="outline"
                size="sm"
                class="h-8 gap-1.5 border-primary/50 bg-primary/10 px-3 text-xs font-medium text-primary hover:border-primary/70 hover:bg-primary/15 dark:border-primary/50 dark:bg-primary/10 dark:text-primary dark:hover:bg-primary/15"
                @click="showPrivacyDialog = true"
              >
                <Shield class="h-3.5 w-3.5 text-primary" />
                {{ t('settings.privacyPolicy') }}
              </Button>
              <span class="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                LOCAL-FIRST / NO TELEMETRY
              </span>
            </div>
            </div>
          </div>
        </div>
      </section>
      </main>
    </div>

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
          <p class="mt-2">{{ t('privacy.sections.noServer.content') }}</p>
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
  import { useUiStore } from '@/stores/uiStore'
  import { useI18n } from '@/composables/useI18n'
  import { describeNetError, describeNetStatus } from '@/net/messages'
  import { enterGameSession } from '@/core/gameSession'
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
    Eye,
    EyeOff,
    Globe2,
    HardDrive,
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
  import { APP_TITLE } from '@/config/brand'

  type AccessMode = 'single' | 'online'

  const router = useRouter()
  const gameStore = useGameStore()
  const netStore = useNetStore()
  const ui = useUiStore()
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

  let serverInfoTimer: number | undefined

  onBeforeUnmount(() => {
    if (pointerRaf) cancelAnimationFrame(pointerRaf)
    if (serverInfoTimer) window.clearTimeout(serverInfoTimer)
  })

  onMounted(() => {
    // 从游戏内点「主菜单」回来时仍保持联机（暂停菜单），但清掉本机持久化令牌：
    // 当前页面还能直接「进入游戏」，刷新网页后必须重新输入密码。
    if (netStore.isOnline) netStore.forgetToken()
    void netStore.loadServerInfo()
  })

  // 启动时不再自动联机；有上次登录过的账号则默认停在联机页，方便一键重连
  const mode = ref<AccessMode>(netStore.enabled || !!netStore.name || !!netStore.token ? 'online' : 'single')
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
    if (netStore.status === 'online') return 'border-[var(--success)]/40 bg-[var(--success)]/10 text-[var(--success)]'
    if (netStore.status === 'error') return 'border-destructive/40 bg-destructive/10 text-destructive'
    if (netStore.isBusy) return 'border-[var(--warn)]/40 bg-[var(--warn)]/10 text-[var(--warn)]'
    return 'text-muted-foreground'
  })

  const serverInvalid = computed(
    () => netStore.error === 'invalid_url' || netStore.error === 'connection_failed'
  )
  const nameInvalid = computed(() => netStore.error === 'auth:name_taken')
  const passwordInvalid = computed(
    () => netStore.error === 'auth:password_required'
      || netStore.error === 'auth:wrong_password'
      || netStore.error === 'auth:account_locked'
  )

  const modeTabs = computed(() => [
    {
      value: 'single' as const,
      label: t('home.modeSingle'),
      icon: Rocket,
      dot: hasLocalSave.value ? 'bg-[var(--success)]' : 'bg-[var(--warn)]'
    },
    {
      value: 'online' as const,
      label: t('home.modeOnline'),
      icon: Globe2,
      dot: netStore.isOnline
        ? 'bg-[var(--success)]'
        : netStore.isBusy
          ? 'bg-[var(--warn)] animate-pulse'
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
      if (serverInfoTimer) window.clearTimeout(serverInfoTimer)
      serverInfoTimer = window.setTimeout(() => { void netStore.loadServerInfo() }, 450)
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

  function openAccountSettings(): void {
    ui.openSettings('account')
  }

  function focusField(id: string) {
    void nextTick(() => document.getElementById(id)?.focus())
  }

  /** 同意隐私协议后的统一入口；force 用于每次单机进入 / 无令牌密码登录时强制确认 */
  const requireAgreement = (action: 'single' | 'online' | 'enter', force = false): boolean => {
    if (!force && gameStore.player.privacyAgreed) return true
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
    if (action === 'single') {
      markLocalGameStarted()
      enterGameSession('single')
    }
    if (action === 'single' || action === 'enter') {
      if (action === 'enter') enterGameSession('online')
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
    // 每次进入单机世界都重新确认隐私协议，不复用上一次的同意状态
    if (requireAgreement('single', true)) {
      markLocalGameStarted()
      enterGameSession('single')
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
    // 没有可用令牌（需要昵称+密码登录）时，每次都重新确认隐私协议
    if (!requireAgreement('online', !netStore.tokenUsable)) return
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
    enterGameSession('online')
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
        enterGameSession('online')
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

  /* 自定义壁纸下保留氛围，但加一层主题化不透明衬底，避免文字直接压在照片上。 */
  html[data-plugin-bg='image'] .home-shell,
  html[data-plugin-bg='slideshow'] .home-shell {
    background:
      radial-gradient(1100px 720px at 12% 6%, color-mix(in oklab, var(--primary) 11%, transparent), transparent 62%),
      radial-gradient(900px 620px at 92% 92%, color-mix(in oklab, #f7bb83 13%, transparent), transparent 58%),
      linear-gradient(
        180deg,
        color-mix(in srgb, var(--background) 90%, transparent),
        color-mix(in srgb, var(--background) 86%, transparent)
      );
    -webkit-backdrop-filter: blur(18px) saturate(1.08);
    backdrop-filter: blur(18px) saturate(1.08);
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
    opacity: 0.55;
    will-change: transform;
  }

  .home-aurora--primary {
    top: -18%;
    left: -12%;
    width: 34rem;
    height: 34rem;
    background: radial-gradient(circle, color-mix(in oklab, var(--primary) 20%, transparent) 0%, transparent 70%);
    animation: aurora-drift 18s ease-in-out infinite alternate;
  }

  .home-aurora--amber {
    right: -10%;
    bottom: 2%;
    width: 26rem;
    height: 26rem;
    background: radial-gradient(circle, color-mix(in oklab, #f7bb83 16%, transparent) 0%, transparent 70%);
    animation: aurora-drift 24s ease-in-out -6s infinite alternate-reverse;
  }

  .hero-copy {
    transform: translate3d(var(--hero-shift-x, 0px), var(--hero-shift-y, 0px), 0);
    transition: transform 0.3s ease-out;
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
  }

  /* 登录终端固定舞台尺寸：切换单机/联机/已连接时卡片大小保持一致 */
  .login-console {
    display: flex;
    flex-direction: column;
  }

  .login-card {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
  }

  .login-card-inner {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
  }

  /* 面板标题固定在标签栏下方，主体在剩余空间内垂直居中，避免内容少的形态底部留白 */
  .login-panel {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    padding-top: 1rem;
  }

  .login-panel-head {
    flex: 0 0 auto;
  }

  .login-panel-main {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    justify-content: center;
  }

  @media (min-width: 1024px) {
    .login-console {
      min-height: min(485px, calc(100dvh - 3rem));
    }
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

  .console-card .primary-action:not(:disabled) {
    color: var(--primary-foreground);
  }

  .dialog-primary:not(:disabled) {
    color: var(--primary-foreground);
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

