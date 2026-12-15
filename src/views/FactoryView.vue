<template>
  <div :class="props.embedded ? 'flex h-full min-h-0 flex-col gap-2 overflow-hidden' : 'container mx-auto flex h-[calc(100svh-3.75rem)] flex-col gap-3 overflow-hidden p-4 sm:p-6'">
    <!-- 紧凑标题栏：与科技/前线等页面共用 -->
    <FactoryPageHeader
      class="shrink-0"
      title="生产中心"
      description="36×36 格子生产区：选择左侧建筑后点击空格放置；拖拽空白框选，Shift 多选，双击建筑打开配置。"
      :icon="Factory"
    >
      <template #badges>
        <Badge variant="outline" class="text-3xs">{{ runningCount }} 运行中</Badge>
        <Badge variant="outline" class="text-3xs">实体 {{ buildings.length }} / {{ MAX_INSTANCES }}</Badge>
      </template>
      <template #actions>
        <FactoryToolDialog label="配给" title="配给优先级" :icon="ListOrdered">
          <FactoryPriority bare />
        </FactoryToolDialog>
        <FactoryToolDialog label="模板" title="产线模板" :icon="LayoutTemplate">
          <FactoryTemplates bare />
        </FactoryToolDialog>
        <FactoryToolDialog label="诊断" title="生产诊断" :icon="Activity">
          <FactoryDiagnostics bare />
        </FactoryToolDialog>
      </template>
    </FactoryPageHeader>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        <!-- 选择与操作工具栏 -->
        <div class="shrink-0 rounded-xl border bg-card/70 p-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" class="h-6 gap-1 px-2 text-3xs" :disabled="selectedCells.length === 0" @click="openBuildDialogForSelection">
              <Plus class="h-3 w-3" />新建
            </Button>
            <Button size="sm" variant="outline" class="h-6 gap-1 px-2 text-3xs" @click="openZoneManager()">
              <MapPinned class="h-3 w-3" />区域
            </Button>
            <Button size="sm" :variant="tool === 'select' ? 'secondary' : 'ghost'" class="h-6 gap-1 px-2 text-3xs" title="框选模式" @click="tool = 'select'">
              <MousePointer2 class="h-3 w-3" />选择
            </Button>
            <Button size="sm" :variant="tool === 'pan' ? 'secondary' : 'ghost'" class="h-6 gap-1 px-2 text-3xs" title="拖动平移画布" @click="tool = 'pan'">
              <Hand class="h-3 w-3" />平移
            </Button>
            <Badge variant="secondary" class="h-6 gap-1 text-3xs">
              <Check class="h-3 w-3" />已选 {{ selectedIds.length }}<span v-if="selectedCells.length"> · 空格 {{ selectedCells.length }}</span>
            </Badge>
            <Button size="sm" variant="outline" class="h-6 gap-1 px-2 text-3xs" :disabled="selectedIds.length === 0" @click="selectSameType">
              <LayoutGrid class="h-3 w-3" />同种类型
            </Button>
            <Button size="sm" variant="outline" class="h-6 px-2 text-3xs" :disabled="buildings.length === 0" @click="selectAll">
              全选
            </Button>
            <Button size="sm" variant="ghost" class="h-6 px-2 text-3xs" :disabled="selectedIds.length === 0 && selectedCells.length === 0" @click="clearSelection">
              清空选择
            </Button>
            <span class="mx-0.5 h-4 w-px bg-border" />
            <Button size="sm" variant="outline" class="h-6 gap-1 px-2 text-3xs" :disabled="selectedIds.length === 0" @click="applyBatch('enable')">
              <Power class="h-3 w-3" />启用
            </Button>
            <Button size="sm" variant="outline" class="h-6 gap-1 px-2 text-3xs" :disabled="selectedIds.length === 0" @click="applyBatch('disable')">
              <PowerOff class="h-3 w-3" />停用
            </Button>
            <Button size="sm" variant="outline" class="h-6 gap-1 px-2 text-3xs" :disabled="selectedIds.length === 0" :title="shortcutHint('clear')" @click="requestClearSelection()">
              <Eraser class="h-3 w-3" />清空槽位
            </Button>
            <Button size="sm" variant="destructive" class="h-6 gap-1 px-2 text-3xs" :disabled="selectedIds.length === 0" @click="requestDemolish">
              <Trash2 class="h-3 w-3" />拆除
            </Button>
            <Button size="sm" variant="outline" class="h-6 gap-1 px-2 text-3xs" :disabled="buildings.length === 0" @click="autoSort">
              <Move class="h-3 w-3" />自动整理
            </Button>
            <Button size="sm" variant="outline" class="h-6 gap-1 px-2 text-3xs" :disabled="selectedIds.length === 0" @click="batchConfigOpen = true">
              <Settings2 class="h-3 w-3" />批量配置
            </Button>
            <template v-if="selectedIds.length > 1">
              <Button size="sm" variant="outline" class="h-6 px-2 text-3xs" @click="batchSection = 'limit'; batchConfigOpen = true">库存上限</Button>
              <Button v-if="selectedBuildings.some(inst => BUILDINGS[inst.type].moduleSlots)" size="sm" variant="outline" class="h-6 px-2 text-3xs" @click="batchSection = 'modules'; batchConfigOpen = true">模块</Button>
            </template>
            <Button size="sm" variant="outline" class="h-6 gap-1 px-2 text-3xs" :disabled="selectedIds.length === 0" :title="shortcutHint('upgrade')" @click="batchUpgrade">
              <ArrowUpCircle class="h-3 w-3" />批量升级
            </Button>
            <Button v-if="selectedBuildings.length === 1" size="sm" variant="outline" class="h-6 px-2 text-3xs" :title="shortcutHint('configure')" @click="openSelected">
              配置
            </Button>
            <div class="ml-auto flex items-center gap-0.5">
              <Button size="sm" variant="ghost" class="h-6 w-6 p-0" :title="canvasActionTitle('缩小', 'zoomOut')" :disabled="cellSize <= minCell" @click="zoomBy(-4)">
                <ZoomOut class="h-3.5 w-3.5" />
              </Button>
              <span class="w-12 text-center text-3xs tabular-nums text-muted-foreground">{{ zoomPercent }}%</span>
              <Button size="sm" variant="ghost" class="h-6 w-6 p-0" :title="canvasActionTitle('放大', 'zoomIn')" @click="zoomBy(4)">
                <ZoomIn class="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="ghost" class="h-6 gap-1 px-1.5 text-3xs" :title="canvasActionTitle('复位画布', 'resetView')" @click="resetCanvas">
                <Scan class="h-3 w-3" />复位
              </Button>
            </div>
          </div>

          <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-3xs text-muted-foreground">
            <span v-if="selectedCells.length" class="flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-primary">
              已选 {{ selectedCells.length }} 个空格，可批量新建
            </span>
            <span v-if="hoverCell" class="tabular-nums">坐标 ({{ hoverCell.x }}, {{ hoverCell.y }})</span>
            <span>左键选择 · Shift 多选/框选 · 双击空格新建 · 双击建筑配置 · WASD 平移 · 滚轮缩放 · Esc 取消</span>
          </div>
        </div>

        <!-- 36×36 格子画布：不套外层 Card，直接铺满剩余空间 -->
        <div
          ref="gridScroll"
          class="relative min-h-0 flex-1 touch-none select-none overflow-clip bg-muted/10"
          data-tutorial="factory-canvas"
          style="background-image: radial-gradient(color-mix(in srgb, var(--border) 45%, transparent) 1px, transparent 1px); background-size: 24px 24px"
          :class="panMode ? (panning ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'"
          @pointerdown="onCanvasPointerDown"
          @pointermove="onCanvasPointerMove"
          @pointerup="onCanvasPointerUp"
          @pointercancel="onCanvasPointerCancel"
          @lostpointercapture="onCanvasPointerCancel"
          @pointerleave="onCanvasPointerLeave"
          @wheel.prevent="onCanvasWheel"
          @dblclick="onCanvasDoubleClick"
          @contextmenu.prevent="onCanvasContextMenu"
        >
          <div
            ref="gridEl"
            class="absolute left-0 top-0 touch-none select-none will-change-transform"
            :style="gridStyle"
            role="grid"
            aria-label="36×36 生产格子图"
          >
            <!-- 区域颜色遮罩：整块 SVG 路径，避免每个格子一个 DOM -->
            <svg class="pointer-events-none absolute inset-0 z-[1]" :width="gridPixels" :height="gridPixels" :viewBox="`0 0 ${gridPixels} ${gridPixels}`">
              <path
                v-for="zone in zones"
                :key="`zone-fill-${zone.id}`"
                :d="zoneFillPath(zone)"
                :fill="zone.color"
                :fill-opacity="hoveredZoneId === zone.id ? 0 : isDark ? 0.22 : 0.14"
              />
            </svg>

            <BuildingTile
              v-for="inst in renderedBuildings"
              :key="inst.id"
              v-memo="[inst.x, inst.y, inst.type, inst.level, inst.enabled, cellSize, selectedSet.has(inst.id), dragTargetIds.has(inst.id)]"
              :building="inst"
              :cell-size="cellSize"
              :selected="selectedSet.has(inst.id)"
              :drag-target="dragTargetIds.has(inst.id)"
            />
            <BuildingStatusLayer :buildings="renderedBuildings" :cell-size="cellSize" :revision="store.revision" />

            <!-- 区域外边界：相邻区域各自向内缩进，边框不重合 -->
            <svg class="pointer-events-none absolute inset-0 z-[12]" :width="gridPixels" :height="gridPixels" :viewBox="`0 0 ${gridPixels} ${gridPixels}`">
              <path
                v-for="zone in zones"
                :key="`zone-border-${zone.id}`"
                :d="zoneBorderPath(zone)"
                fill="none"
                :stroke="zone.color"
                stroke-width="1.6"
                stroke-linecap="round"
                opacity="0.92"
              />
            </svg>

            <!-- 区域名称：悬停区域时隐藏，始终浮在遮罩之上 -->
            <div
              v-for="zone in zones"
              v-show="hoveredZoneId !== zone.id"
              :key="`zone-label-${zone.id}`"
              class="pointer-events-none absolute z-[13] flex max-w-48 items-center justify-center text-3xs font-medium text-foreground"
              :class="zone.icon ? 'p-0.5' : 'rounded px-1.5 py-0.5 shadow-sm'"
              :style="{
                ...zoneLabelStyle(zone),
                backgroundColor: zone.icon ? 'transparent' : 'color-mix(in srgb, var(--background) 88%, transparent)',
                border: zone.icon ? 'none' : `1px solid ${zone.color}`
              }"
              :title="zone.name"
            >
              <FactoryIcon v-if="zone.icon" :id="zone.icon" size="2xl" class="drop-shadow-lg" />
              <span v-else class="truncate">{{ zone.name }}</span>
            </div>

            <svg class="pointer-events-none absolute inset-0 z-30" :width="gridPixels" :height="gridPixels" :viewBox="`0 0 ${gridPixels} ${gridPixels}`">
              <path :d="dragGhostPath" fill="currentColor" class="text-primary" fill-opacity="0.15" stroke="currentColor" stroke-width="2" />
            </svg>
            <svg class="pointer-events-none absolute inset-0 z-[9]" :width="gridPixels" :height="gridPixels" :viewBox="`0 0 ${gridPixels} ${gridPixels}`">
              <path :d="selectedCellPath" fill="currentColor" class="text-primary" fill-opacity="0.1" stroke="currentColor" stroke-opacity="0.6" stroke-width="1.5" />
            </svg>
            <div v-if="marquee" class="pointer-events-none absolute z-20 border-2 border-primary bg-primary/10" :style="marqueeStyle" />
          </div>

          <div
            v-if="buildings.length === 0"
            class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-6 text-center"
          >
            <div class="rounded-lg border border-dashed bg-background/80 px-4 py-3 text-xs text-muted-foreground">
              双击空白格打开建筑库；也可以先框选多个空格再批量建造
            </div>
          </div>
        </div>
      </div>

    <InstancePanel v-model:open="panelOpen" :instance-id="activeId" />
    <BuildLibraryDialog v-model:open="buildDialogOpen" :cells="buildCells" @build="buildFromLibrary" />
    <ZoneManager v-model:open="zoneManagerOpen" v-model:zone-id="managedZoneId" :zones="zones" :cells="selectedRegionCells" @create="createFromManager" @locate="locateZone" />
    <ZoneDialog v-model:open="zoneDialogOpen" :cells="zoneCells" :zones="zones" @create="createZoneFromDialog" />
    <BatchConfigDialog :initial-section="batchSection" @update:open="!$event && (batchSection = '')"
      v-model:open="batchConfigOpen"
      :buildings="selectedBuildings"
      @recipe="batchRecipe"
      @ore="batchOre"
      @copy="batchCopyConfig"
      @upgrade="batchUpgrade"
    />

    <!-- 实例悬浮提示 -->
    <Teleport to="body">
      <div
        v-if="tooltipInstance && !dragState && !contextMenu"
        class="pointer-events-none fixed z-[80] w-60 rounded-lg border bg-popover/95 px-2.5 py-2 text-popover-foreground shadow-xl backdrop-blur-sm"
        :style="tooltipStyle"
      >
        <div class="flex items-center gap-1.5">
          <FactoryIcon :id="tooltipInstance.type" size="sm" />
          <span class="truncate text-xs font-medium">{{ BUILDINGS[tooltipInstance.type].name }}</span>
          <Badge variant="secondary" class="ml-auto text-3xs">Lv{{ tooltipInstance.level }}</Badge>
        </div>
        <div class="mt-1 flex items-center justify-between text-3xs text-muted-foreground">
          <span class="tabular-nums">坐标 ({{ tooltipInstance.x }}, {{ tooltipInstance.y }})</span>
          <span>{{ STATUS_LABEL[statusOf(tooltipInstance)] }}</span>
        </div>
        <div class="mt-1 text-3xs text-muted-foreground">
          槽位 {{ activeSlotCount(tooltipInstance) }} / {{ tooltipInstance.slots.length }}
          <span v-if="tooltipInstance.modules.filter(Boolean).length"> · 模块 {{ tooltipInstance.modules.filter(Boolean).length }}</span>
        </div>
        <p v-for="issue in tooltipProductionIssues" :key="issue" class="mt-1 text-xs text-[var(--warn)]">{{ issue }}</p>
        <div class="mt-1.5 grid grid-cols-8 gap-0.5">
          <div
            v-for="(slot, index) in tooltipSlotCells"
            :key="index"
            class="flex h-5 items-center justify-center rounded border"
            :class="slotCellClass(slot)"
          >
            <FactoryIcon v-if="slotIconId(slot)" :id="slotIconId(slot)!" size="xs" />
          </div>
        </div>
        <div class="mt-1.5 flex items-center justify-between border-t pt-1 text-3xs text-muted-foreground">
          <span>双击打开配置</span>
          <span>右键更多</span>
        </div>
      </div>
    </Teleport>
    <Teleport to="body">
      <div v-if="contextMenu" class="fixed inset-0 z-[90]" @pointerdown.self="closeContextMenu">
        <div class="factory-context-menu fixed w-56 rounded-xl border bg-popover p-1 text-popover-foreground shadow-xl" :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }" @contextmenu.prevent>
          <div class="flex items-center gap-1.5 px-2 py-1.5 text-2xs font-medium">
            <FactoryIcon v-if="contextMenuInstance" :id="contextMenuInstance.type" size="sm" />
            <span class="truncate">{{ contextMenuInstance ? BUILDINGS[contextMenuInstance.type].name : '' }}</span>
            <Badge variant="outline" class="ml-auto text-3xs">格 ({{ contextMenuInstance?.x }}, {{ contextMenuInstance?.y }})</Badge>
          </div>
          <div class="my-1 h-px bg-border" />
          <button
            v-if="selectedCells.length"
            type="button"
            class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent"
            @click="openBuildFromSelection"
          >
            <Plus class="h-3.5 w-3.5" />新建建筑（{{ selectedCells.length }} 空格）
            <kbd v-if="shortcutHint('build')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('build') }}</kbd>
          </button>
          <button
            v-if="selectedRegionCells.length"
            type="button"
            class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent"
            @click="openZoneDialogFromContext"
          >
            <MapPinned class="h-3.5 w-3.5" />创建区域（{{ selectedRegionCells.length }} 格）
            <kbd v-if="shortcutHint('createZone')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('createZone') }}</kbd>
          </button>
          <button v-if="contextZone" type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="openZoneManager(contextZone)">
            <MapPinned class="h-3.5 w-3.5" />管理此区域
            <kbd v-if="shortcutHint('manageZone')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('manageZone') }}</kbd>
          </button>
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="openContextInstance">
            <Settings2 class="h-3.5 w-3.5" />打开配置
          <kbd v-if="shortcutHint('configure')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('configure') }}</kbd>
          </button>
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="copyContextConfig">
            <Copy class="h-3.5 w-3.5" />复制配置
          <kbd v-if="shortcutHint('copy')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('copy') }}</kbd>
          </button>
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent disabled:text-[var(--text-3)] disabled:opacity-100"
            :disabled="!canPasteContext"
            @click="pasteContextConfig"
          >
            <ClipboardPaste class="h-3.5 w-3.5" />粘贴到此建筑
          <kbd v-if="shortcutHint('paste')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('paste') }}</kbd>
          </button>
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent disabled:text-[var(--text-3)] disabled:opacity-100"
            :disabled="contextSelectionTargets.length === 0"
            @click="pasteContextToSelection"
          >
            <ClipboardPaste class="h-3.5 w-3.5" />粘贴到选中同类型（{{ contextSelectionTargets.length }}）
          <kbd v-if="shortcutHint('paste')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('paste') }}</kbd>
          </button>
          <div class="my-1 h-px bg-border" />
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="toggleContextEnabled">
            <Power v-if="contextMenuInstance?.enabled" class="h-3.5 w-3.5" />
            <PowerOff v-else class="h-3.5 w-3.5" />
            {{ contextMenuInstance?.enabled ? '停用' : '启用' }}
            <kbd v-if="shortcutHint('togglePower')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('togglePower') }}</kbd>
          </button>
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="upgradeContext">
            <ArrowUpCircle class="h-3.5 w-3.5" />升级
          <kbd v-if="shortcutHint('upgrade')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('upgrade') }}</kbd>
          </button>
        <button v-if="contextMenuInstance && contextMenuInstance.level < MAX_LEVEL" type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="upgradeBuildings([contextMenuInstance], true)">
          <ArrowUpCircle class="h-3.5 w-3.5" />升至上限
          <kbd v-if="shortcutHint('upgradeMax')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('upgradeMax') }}</kbd>
        </button>
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="clearContextSlots">
            <Eraser class="h-3.5 w-3.5" />清空槽位
          <kbd v-if="shortcutHint('clear')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('clear') }}</kbd>
          </button>
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="selectContextType">
            <LayoutGrid class="h-3.5 w-3.5" />选择同种类型
          </button>
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="focusContextInstance">
            <Crosshair class="h-3.5 w-3.5" />居中显示
          <kbd v-if="shortcutHint('focus')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('focus') }}</kbd>
          </button>
          <div class="my-1 h-px bg-border" />
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs text-destructive hover:bg-destructive/10" @click="demolishContext">
            <Trash2 class="h-3.5 w-3.5" />拆除
          </button>
        </div>
      </div>
    </Teleport>

    <!-- 空格右键菜单 -->
    <Teleport to="body">
      <div v-if="cellContextMenu" class="fixed inset-0 z-[90]" @pointerdown.self="closeCellContextMenu">
        <div class="factory-context-menu fixed w-52 rounded-xl border bg-popover p-1 text-popover-foreground shadow-xl" :style="{ left: `${cellContextMenu.x}px`, top: `${cellContextMenu.y}px` }" @contextmenu.prevent>
          <div class="px-2 py-1.5 text-2xs font-medium">空格 × {{ cellContextMenu.cells.length }}</div>
          <div class="my-1 h-px bg-border" />
          <button v-if="cellContextMenu.zone" type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="openZoneManager(cellContextMenu.zone)">
            <MapPinned class="h-3.5 w-3.5" />管理此区域
            <kbd v-if="shortcutHint('manageZone')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('manageZone') }}</kbd>
          </button>
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="openBuildFromCellMenu">
            <Plus class="h-3.5 w-3.5" />新建建筑
            <kbd v-if="shortcutHint('build')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('build') }}</kbd>
          </button>
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="openZoneDialogFromCellMenu">
            <MapPinned class="h-3.5 w-3.5" />创建区域（{{ selectedRegionCells.length }} 格）
            <kbd v-if="shortcutHint('createZone')" class="ml-auto text-3xs text-muted-foreground">{{ shortcutHint('createZone') }}</kbd>
          </button>
          <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-2xs hover:bg-accent" @click="clearCellContextSelection">
            <X class="h-3.5 w-3.5" />取消选择
          </button>
        </div>
      </div>
    </Teleport>

    <AlertDialog :open="Boolean(pendingShortcutAction)" @update:open="!$event && (pendingShortcutAction = null)">
      <AlertDialogContent @open-auto-focus="focusConfirmation">
        <AlertDialogHeader>
          <AlertDialogTitle>{{ pendingShortcutAction?.title }}</AlertDialogTitle>
          <AlertDialogDescription>此操作会修改选中建筑的槽位配置。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <Button data-factory-confirm @click="confirmShortcutAction">确认</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog :open="demolishOpen" @update:open="demolishOpen = $event">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>拆除 {{ pendingDemolishIds.length }} 座建筑？</AlertDialogTitle>
          <AlertDialogDescription>
            拆除后返还 50% 基础材料，已安装模块退回仓库。此操作不可撤销。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel @click="demolishOpen = false">取消</AlertDialogCancel>
          <AlertDialogAction class="bg-destructive text-destructive-foreground hover:bg-destructive/90" @click="confirmDemolish">确认拆除</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>


<script setup lang="ts">
import { ref as sectionRef } from 'vue'
const batchSection = sectionRef('')
import { Activity, ArrowUpCircle, Check, ClipboardPaste, Copy, Crosshair, Eraser, Factory, Hand, LayoutGrid, LayoutTemplate, ListOrdered, MapPinned, MousePointer2, Move, Plus, Power, PowerOff, Scan, Settings2, Trash2, X, ZoomIn, ZoomOut } from 'lucide-vue-next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import FactoryIcon from '@/components/factory/FactoryIcon.vue'
import BuildingTile from '@/components/factory/BuildingTile.vue'
import BuildingStatusLayer from '@/components/factory/BuildingStatusLayer.vue'
import FactoryPageHeader from '@/components/factory/FactoryPageHeader.vue'
import BatchConfigDialog from '@/components/factory/BatchConfigDialog.vue'
import BuildLibraryDialog from '@/components/factory/BuildLibraryDialog.vue'
import ZoneManager from '@/components/factory/ZoneManager.vue'
import ZoneDialog from '@/components/factory/ZoneDialog.vue'
import InstancePanel from '@/components/factory/InstancePanel.vue'
import FactoryDiagnostics from '@/components/factory/FactoryDiagnostics.vue'
import FactoryPriority from '@/components/factory/FactoryPriority.vue'
import FactoryTemplates from '@/components/factory/FactoryTemplates.vue'
import FactoryToolDialog from '@/components/factory/FactoryToolDialog.vue'
import { BUILDINGS, MAX_INSTANCES } from '@/config/gameConfig'
import { MAX_LEVEL } from '@/config/gameConfig'
import { useFactoryView } from '../composables/useFactoryView'

const props = defineProps<{ embedded?: boolean }>()

const { store, isDark, buildings, runningCount, selectedIds, selectedSet, selectedBuildings, panelOpen, activeId, selectedCells, selectedRegionCells, selectedCellPath, zones, zoneManagerOpen, managedZoneId, zoneDialogOpen, zoneCells, buildDialogOpen, buildCells, cellContextMenu, clearSelection, selectAll, selectSameType, openSelected, cellSize, tool, gridScroll, gridEl, panning, hoverCell, dragState, tooltipInstance, tooltipProductionIssues, contextMenu, gridPixels, minCell, zoomPercent, panMode, gridStyle, renderedBuildings, hoveredZoneId, zoneFillPath, zoneLabelStyle, zoneBorderPath, openZoneManager, createFromManager, locateZone, createZoneFromDialog, openZoneDialogFromContext, openZoneDialogFromCellMenu, openBuildDialogForSelection, buildFromLibrary, openBuildFromSelection, openBuildFromCellMenu, clearCellContextSelection, onCanvasContextMenu, closeCellContextMenu, slotIconId, slotCellClass, contextMenuInstance, contextZone, contextSelectionTargets, canPasteContext, marquee, marqueeStyle, resetCanvas, zoomBy, onCanvasWheel, onCanvasPointerDown, onCanvasPointerMove, onCanvasPointerUp, onCanvasPointerCancel, onCanvasPointerLeave, onCanvasDoubleClick, STATUS_LABEL, statusOf, activeSlotCount, demolishOpen, pendingDemolishIds, batchConfigOpen, applyBatch, requestDemolish, batchUpgrade, upgradeBuildings, batchRecipe, batchOre, batchCopyConfig, closeContextMenu, dragTargetIds, dragGhostPath, tooltipStyle, tooltipSlotCells, openContextInstance, copyContextConfig, pasteContextConfig, pasteContextToSelection, toggleContextEnabled, upgradeContext, clearContextSlots, selectContextType, focusContextInstance, demolishContext, confirmDemolish, autoSort, shortcutHint, canvasActionTitle, pendingShortcutAction, focusConfirmation, confirmShortcutAction, requestClearSelection } = useFactoryView()
// 模板 ref 由 Vue 在挂载时写入；显式引用避免 noUnusedLocals 误报。
void gridScroll
void gridEl
</script>
