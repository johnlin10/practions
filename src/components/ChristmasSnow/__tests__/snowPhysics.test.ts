import { describe, expect, it } from 'vitest'
import {
  AVALANCHE_OVERLOAD_THRESHOLD,
  MAX_SNOW_HEIGHT,
  SNOW_WIND_PROFILES,
  cornerDropAt,
  createSnowIsland,
  depositSnow,
  easeWindProfile,
  maxSnowHeightAt,
  sampleHeight,
  shakeSnowFromTabMotion,
  stepChunks,
  stepFlakes,
  syncIslandLiveLifts,
  syncSnowIslands,
  targetFlakeCount,
  triggerAvalancheIfOverloaded,
  updateIslandBaseY,
  type IslandLayout,
  type SnowChunk,
  type Snowflake,
  type TabKinematics,
} from '@/components/ChristmasSnow/snowPhysics'

const THREE_ISLANDS: IslandLayout[] = [
  { left: 0, width: 72, tabs: [{ left: 0, right: 72, liftY: -3 }] },
  {
    left: 80,
    width: 220,
    tabs: [
      { left: 0, right: 73, liftY: 0 },
      { left: 73, right: 147, liftY: 0 },
      { left: 147, right: 220, liftY: 0 },
    ],
  },
  { left: 308, width: 72, tabs: [{ left: 0, right: 72, liftY: 0 }] },
]

function makeFlake(x: number, y: number): Snowflake {
  return {
    x,
    y,
    kind: 'dot',
    radius: 3.5,
    vy: 50,
    swayAmp: 0,
    swayFreq: 1,
    swayPhase: 0,
    angle: 0,
    spin: 0,
  }
}

describe('snowPhysics', () => {
  it('浮島邊緣圓角收斂至 0，中央上限不超過 MAX_SNOW_HEIGHT', () => {
    expect(maxSnowHeightAt(0, 100)).toBe(0)
    expect(maxSnowHeightAt(100, 100)).toBe(0)
    expect(maxSnowHeightAt(50, 100)).toBeCloseTo(MAX_SNOW_HEIGHT, 5)
    expect(cornerDropAt(50, 100)).toBe(0)
    expect(cornerDropAt(2, 100)).toBeGreaterThan(4)
  })

  it('雪花落於浮島上緣會堆積，落在浮島縫隙與兩側則直接飄出螢幕底部', () => {
    const islands = THREE_ISLANDS.map(createSnowIsland)
    const navBounds = { left: 100, top: 700 }

    // 1. 落在中間浮島正上方（x = 100 + 80 + 110 = 290）
    const hitFlake = makeFlake(290, 698)
    // 2. 落在左、中浮島的 8px 縫隙（x = 100 + 76 = 176）
    const gapFlake = makeFlake(176, 698)
    // 3. 落在導覽列左側外部（x = 40）
    const outsideFlake = makeFlake(40, 698)

    const flakes = [hitFlake, gapFlake, outsideFlake]
    const changed = stepFlakes(
      flakes,
      0.05,
      0,
      580,
      800,
      navBounds,
      islands,
      true,
      undefined,
      () => 0.5,
    )

    expect(changed).toBe(true)
    // 中間浮島積了雪，左右浮島仍為 0
    expect(sampleHeight(islands[1], 110)).toBeGreaterThan(0.5)
    expect(sampleHeight(islands[0], 36)).toBe(0)
    expect(sampleHeight(islands[2], 36)).toBe(0)
    // 命中的雪花已回到畫面上方重生，縫隙與外部的雪花繼續往下飄
    expect(flakes[0].y).toBeLessThan(0)
    expect(flakes[1].y).toBeGreaterThan(700)
    expect(flakes[2].y).toBeGreaterThan(700)
  })

  it('導覽列收起時（canAccumulate=false）雪花不堆積，直接穿過底部', () => {
    const islands = THREE_ISLANDS.map(createSnowIsland)
    const navBounds = { left: 100, top: 700 }
    const flakes = [makeFlake(290, 698)]

    const changed = stepFlakes(
      flakes,
      0.05,
      0,
      580,
      800,
      navBounds,
      islands,
      false,
      undefined,
      () => 0.5,
    )

    expect(changed).toBe(false)
    expect(sampleHeight(islands[1], 110)).toBe(0)
    expect(flakes[0].y).toBeGreaterThan(700)
  })

  it('大量積雪受安息角與高度上限約束，且視窗縮放時保留積雪', () => {
    const islands = THREE_ISLANDS.map(createSnowIsland)
    for (let i = 0; i < 40; i++) {
      depositSnow(islands[1], 110, 2)
    }

    const heights = islands[1].heights
    for (let i = 0; i < heights.length; i++) {
      expect(heights[i]).toBeLessThanOrEqual(MAX_SNOW_HEIGHT + 0.01)
    }
    // 鄰格落差平滑不尖銳
    const mid = Math.floor(heights.length / 2)
    expect(Math.abs(heights[mid] - heights[mid + 1])).toBeLessThanOrEqual(2)

    // 縮放寬度後仍保有積雪
    const resized = syncSnowIslands(islands, [
      { left: 0, width: 64, tabs: [{ left: 0, right: 64, liftY: 0 }] },
      { left: 72, width: 180, tabs: [{ left: 0, right: 180, liftY: -3 }] },
      { left: 260, width: 64, tabs: [{ left: 0, right: 64, liftY: 0 }] },
    ])
    expect(sampleHeight(resized[1], 90)).toBeGreaterThan(5)
    // 切換選中分頁時 baseY 會平滑過渡到目標 -3px
    expect(updateIslandBaseY(resized[1], 0.05)).toBe(true)
    for (let i = 0; i < 30; i++) updateIslandBaseY(resized[1], 0.05)
    expect(resized[1].baseY[Math.floor(resized[1].baseY.length / 2)]).toBe(-3)
  })

  it('按鈕 hover 上浮（-1.5px）與按下（0px）時，即時同步該按鈕範圍內的積雪基準位移', () => {
    const middle = createSnowIsland(THREE_ISLANDS[1])
    // 中間浮島有三個分頁：[0..73]、[73..147]、[147..220]
    // 模擬滑鼠移到第二顆「練習」上浮 -1.5px
    const movedHover = syncIslandLiveLifts(middle, [
      { left: 0, right: 73, liftY: 0 },
      { left: 73, right: 147, liftY: -1.5 },
      { left: 147, right: 220, liftY: 0 },
    ])
    expect(movedHover).toBe(true)
    expect(middle.baseY[Math.round(35 / middle.binWidth)]).toBe(0)
    expect(middle.baseY[Math.round(110 / middle.binWidth)]).toBe(-1.5)
    expect(middle.baseY[Math.round(185 / middle.binWidth)]).toBe(0)

    // 模擬按下按鈕回到 0px
    const movedPress = syncIslandLiveLifts(middle, [
      { left: 0, right: 73, liftY: 0 },
      { left: 73, right: 147, liftY: 0 },
      { left: 147, right: 220, liftY: 0 },
    ])
    expect(movedPress).toBe(true)
    expect(middle.baseY[Math.round(110 / middle.binWidth)]).toBe(0)
    // 靜止未變動時回傳 false，不觸發多餘重繪
    expect(
      syncIslandLiveLifts(middle, [
        { left: 0, right: 73, liftY: 0 },
        { left: 73, right: 147, liftY: 0 },
        { left: 147, right: 220, liftY: 0 },
      ]),
    ).toBe(false)
  })

  it('浮島堆滿繼續接雪時觸發自然雪崩：削低該區積雪並產生墜落碎雪塊，飄出底部後自動清理', () => {
    const island = createSnowIsland(THREE_ISLANDS[1])
    const navBounds = { left: 100, top: 700 }

    // 堆到滿載並累積足夠超載雪量
    for (let i = 0; i < 20; i++) {
      depositSnow(island, 110, 2)
    }
    const beforeH = sampleHeight(island, 110)
    expect(beforeH).toBeGreaterThanOrEqual(MAX_SNOW_HEIGHT * 0.9)
    expect(island.overload).toBeGreaterThanOrEqual(AVALANCHE_OVERLOAD_THRESHOLD)

    const chunks: SnowChunk[] = triggerAvalancheIfOverloaded(
      island,
      110,
      navBounds,
      () => 0.5,
    )

    // 積雪大幅削低、超載歸零，並產生 8～14 顆碎雪塊
    expect(chunks.length).toBeGreaterThanOrEqual(8)
    expect(chunks.length).toBeLessThanOrEqual(14)
    expect(island.overload).toBe(0)
    expect(sampleHeight(island, 110)).toBeLessThan(beforeH * 0.5)

    // 推進重力墜落，碎雪塊全數掉出 800px 視窗底部後自動清空
    for (let step = 0; step < 40; step++) {
      stepChunks(chunks, 0.05, 800)
    }
    expect(chunks.length).toBe(0)
  })

  it('按鈕慣性震落：薄雪黏得住不震落，厚雪依位移幅度自然震落且只影響該顆按鈕', () => {
    const navBounds = { left: 100, top: 700 }
    const middleTab = { left: 73, right: 147, liftY: 0 }

    // 1. 較薄的雪（< 5px）即使完整 3px 回彈也不會被震落
    const thinIsland = createSnowIsland(THREE_ISLANDS[1])
    depositSnow(thinIsland, 110, 4)
    const thinKin: TabKinematics = { prevY: 0, prevVy: 0, cooldown: 0 }
    expect(
      shakeSnowFromTabMotion(
        thinIsland,
        { ...middleTab, liftY: -0.65 },
        thinKin,
        0.016,
        navBounds,
        () => 0.5,
      ),
    ).toHaveLength(0)

    // 2. 厚雪時，hover 小幅度（1.5px 曲線初速 ~0.31px/frame）不會誤震落，
    //    按下／回彈大幅度（3px 曲線初速 ~0.65px/frame）才溫和震落 1～4 顆且帶向上慣性拋起
    const hoverIsland = createSnowIsland(THREE_ISLANDS[1])
    const pressIsland = createSnowIsland(THREE_ISLANDS[1])
    for (let i = 0; i < 18; i++) {
      depositSnow(hoverIsland, 35, 2)
      depositSnow(hoverIsland, 110, 2)
      depositSnow(pressIsland, 35, 2)
      depositSnow(pressIsland, 110, 2)
    }
    const leftBefore = sampleHeight(pressIsland, 35)
    const midBefore = sampleHeight(pressIsland, 110)

    const hoverKin: TabKinematics = { prevY: 0, prevVy: 0, cooldown: 0 }
    const hoverChunks = shakeSnowFromTabMotion(
      hoverIsland,
      { ...middleTab, liftY: -0.31 },
      hoverKin,
      0.016,
      navBounds,
      () => 0.5,
    )

    const popKin: TabKinematics = { prevY: 0, prevVy: 0, cooldown: 0 }
    const popChunks = shakeSnowFromTabMotion(
      pressIsland,
      { ...middleTab, liftY: -0.65 },
      popKin,
      0.016,
      navBounds,
      () => 0.5,
    )

    expect(hoverChunks).toHaveLength(0)
    expect(popChunks.length).toBeGreaterThanOrEqual(1)
    expect(popChunks.length).toBeLessThanOrEqual(4)
    // 向上回彈時碎雪會帶負的初速度（微微向上拋起）
    expect(popChunks.every((c) => c.vy < 0)).toBe(true)
    // 中間按鈕溫和震掉一層表雪（不會一口氣削光），左側未移動按鈕幾乎維持原高度
    const midDrop = midBefore - sampleHeight(pressIsland, 110)
    expect(midDrop).toBeGreaterThan(0.3)
    expect(midDrop).toBeLessThan(2.5)
    expect(Math.abs(sampleHeight(pressIsland, 35) - leftBefore)).toBeLessThan(
      0.1,
    )

    // 3. 280ms 冷卻期間不重複狂噴
    expect(
      shakeSnowFromTabMotion(
        pressIsland,
        { ...middleTab, liftY: -1.3 },
        popKin,
        0.016,
        navBounds,
        () => 0.5,
      ),
    ).toHaveLength(0)
  })

  it('雪量與風勢設定：五檔嚴格遞增、暴風大幅斜吹且平滑過渡，調小雪量時待雪花自然出界才退場', () => {
    const counts = (
      ['sparse', 'light', 'default', 'heavy', 'blizzard'] as const
    ).map((amount) => targetFlakeCount(800, amount))
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]).toBeGreaterThan(counts[i - 1])
    }
    expect(counts[4]).toBeGreaterThanOrEqual(90)

    const winds = (['still', 'calm', 'breeze', 'strong', 'gale'] as const).map(
      (wind) => SNOW_WIND_PROFILES[wind].wind,
    )
    for (let i = 1; i < winds.length; i++) {
      expect(winds[i]).toBeGreaterThan(winds[i - 1])
    }

    // 暴風讓水平位移遠大於微風（大傾角狂吹），且平滑過渡不會瞬間跳變
    const calmFlake = makeFlake(100, 100)
    const galeFlake = makeFlake(100, 100)
    stepFlakes(
      [calmFlake],
      0.05,
      0,
      580,
      800,
      null,
      [],
      false,
      undefined,
      () => 0.5,
      SNOW_WIND_PROFILES.calm,
    )
    stepFlakes(
      [galeFlake],
      0.05,
      0,
      580,
      800,
      null,
      [],
      false,
      undefined,
      () => 0.5,
      SNOW_WIND_PROFILES.gale,
    )
    expect(galeFlake.x - 100).toBeGreaterThan((calmFlake.x - 100) * 10)
    expect(galeFlake.x - 100).toBeGreaterThan(15)

    const windState = { ...SNOW_WIND_PROFILES.still }
    easeWindProfile(windState, SNOW_WIND_PROFILES.gale, 0.1)
    expect(windState.wind).toBeGreaterThan(SNOW_WIND_PROFILES.still.wind)
    expect(windState.wind).toBeLessThan(SNOW_WIND_PROFILES.gale.wind)

    // 調小雪量時，超出目標數量的雪花在飄出底部時自然退場而不憑空從半空刪除
    const exitingFlakes = [makeFlake(100, 818), makeFlake(200, 200)]
    stepFlakes(
      exitingFlakes,
      0.05,
      0,
      580,
      800,
      null,
      [],
      false,
      undefined,
      () => 0.5,
      SNOW_WIND_PROFILES.calm,
      1,
    )
    expect(exitingFlakes).toHaveLength(1)
    expect(exitingFlakes[0].x).toBeGreaterThan(195)
  })

  it('首頁 Logo 額外接雪面：左右兩塊方塊各自接雪，中間縫隙讓雪花直接穿過', () => {
    const s = 72 / 1024
    const logoIslands = [
      createSnowIsland({
        left: 0,
        width: 674 * s,
        tabs: [],
        leftRadius: 256 * s,
        rightRadius: 24 * s,
        maxHeight: 9,
      }),
      createSnowIsland({
        left: 784 * s,
        width: 240 * s,
        tabs: [],
        leftRadius: 24 * s,
        rightRadius: 228 * s,
        maxHeight: 6.5,
      }),
    ]
    const logoTarget = { bounds: { left: 200, top: 260 }, islands: logoIslands }
    const changedIndexes: number[] = []

    // 1. 落在左側主體（x = 225）、2. 穿過中間縫隙（x = 251）、3. 落在右上小方塊（x = 261）
    const flakes = [
      makeFlake(225, 258),
      makeFlake(251, 258),
      makeFlake(261, 258),
    ]
    stepFlakes(
      flakes,
      0.05,
      0,
      580,
      800,
      null,
      [],
      false,
      undefined,
      () => 0.5,
      SNOW_WIND_PROFILES.still,
      undefined,
      [logoTarget],
      (idx) => changedIndexes.push(idx),
    )

    expect(changedIndexes.length).toBeGreaterThanOrEqual(2)
    expect(sampleHeight(logoIslands[0], 25)).toBeGreaterThan(0.5)
    expect(sampleHeight(logoIslands[1], 6)).toBeGreaterThan(0.5)
    // 命中 Logo 的兩顆雪花重生，中間縫隙那顆繼續往下飄
    expect(flakes[0].y).toBeLessThan(0)
    expect(flakes[1].y).toBeGreaterThan(260)
    expect(flakes[2].y).toBeLessThan(0)
  })
})
