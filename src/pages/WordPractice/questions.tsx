import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { VocabularyQuestion } from '@/types/questions'
import { buildPuzzle, type WordStep } from '@/data/wordPractice'
import { shuffle } from '@/utils/pick-questions'
import { generatePVQCOptions } from '@/utils/pvqc-helpers'
import { isNearlySpelled, isSpelledRight } from '@/utils/scoring'
import { playFeedbackSound } from '@/utils/sound'
import { speakEnglish } from '@/utils/tts'
import { OptionMark, revealClass } from '@/pages/Quiz/components/option-mark'
import { useTileDrag } from './useTileDrag'

export interface QuestionProps {
  kind: WordStep['kind']
  words: VocabularyQuestion[]
  // 題庫的全部單字，用來產生選項
  bank: VocabularyQuestion[]
  // 換題時舊題還在滑出，不再自動播放發音
  active: boolean
  // 這次練習選了「現在不做聽力題」：不自動播放，仍可自己點
  silent: boolean
  onSpeechError: () => void
  // typed 為拼寫題輸入的內容，答錯時用來標出拼錯的位置
  onAnswer: (correct: boolean, hinted?: boolean, typed?: string) => void
}

/** 播放發音；auto 為題目滑入後自動播放一次。停止播放由練習頁統一處理。 */
function useSpeech(
  english: string,
  { active, onSpeechError }: Pick<QuestionProps, 'active' | 'onSpeechError'>,
  auto: boolean,
) {
  const [playing, setPlaying] = useState(false)
  const play = (): void => {
    setPlaying(true)
    speakEnglish(english, {
      rate: 0.85,
      onEnd: () => setPlaying(false),
      onError: () => {
        setPlaying(false)
        onSpeechError()
      },
    })
  }
  const enabled = active && auto
  useEffect(() => {
    if (!enabled) return
    const timer = setTimeout(play, 380)
    return () => clearTimeout(timer)
    // 只在題目出現時播放一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled])
  return { playing, play }
}

/** 小喇叭：放在單字下方的文字按鈕。 */
function SpeakButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="word-speak"
      data-sound="none"
      aria-label="播放發音"
      onClick={onClick}
    >
      <span className="material-symbols-rounded" aria-hidden="true">
        volume_up
      </span>
    </button>
  )
}

/** 大播放鈕：聽力題與單字卡。 */
function PlayButton({
  playing,
  onClick,
  label,
}: {
  playing: boolean
  onClick: () => void
  label?: string
}) {
  return (
    <button
      type="button"
      className={`word-play${playing ? ' playing' : ''}`}
      data-sound="none"
      aria-label="播放發音"
      onClick={onClick}
    >
      <span className="material-symbols-rounded" aria-hidden="true">
        volume_up
      </span>
      {label}
    </button>
  )
}

/** 單字卡：新單字第一次出現。 */
export function CardQuestion({
  words: [word],
  onMeet,
  ...rest
}: QuestionProps & { onMeet: (known: boolean) => void }) {
  const { playing, play } = useSpeech(word.english, rest, true)
  return (
    <>
      <div className="question-content">
        <div className="word-prompt card">
          <strong>{word.english}</strong>
          <PlayButton playing={playing} onClick={play} />
          <span className="word-chinese">{word.chinese}</span>
        </div>
      </div>
      <div className="word-foot stacked">
        <button className="quiz-check-btn" onClick={() => onMeet(false)}>
          繼續
        </button>
        <button className="word-text-btn" onClick={() => onMeet(true)}>
          我認得這個單字
        </button>
      </div>
    </>
  )
}

/** 選擇：英文選中文、聽發音選中文、中文選英文。選了就看對錯。 */
export function ChoiceQuestion(props: QuestionProps) {
  const {
    kind,
    words: [word],
    bank,
    onAnswer,
  } = props
  const toEnglish = kind === 'recall'
  const listen = kind === 'listen'
  const answer = toEnglish ? word.english : word.chinese
  const [options] = useState(
    () =>
      generatePVQCOptions(
        word,
        bank,
        toEnglish ? 'pvqc_listen_english' : 'pvqc_read',
      ).options,
  )
  const [selected, setSelected] = useState<string | null>(null)
  const { playing, play } = useSpeech(word.english, props, listen)
  const revealed = selected !== null

  return (
    <>
      <div className="question-content">
        <div className="word-prompt">
          {listen ? (
            <PlayButton playing={playing} onClick={play} label="播放發音" />
          ) : (
            <>
              <strong>{toEnglish ? word.chinese : word.english}</strong>
              {!toEnglish && <SpeakButton onClick={play} />}
            </>
          )}
        </div>
        <div className={`options${revealed ? ' revealed' : ''}`}>
          {options.map((option) => {
            const mark = revealed
              ? revealClass(option === answer, option === selected)
              : ''
            return (
              <button
                key={option}
                type="button"
                className={`option ${mark}`}
                aria-disabled={revealed}
                onClick={
                  revealed
                    ? undefined
                    : () => {
                        setSelected(option)
                        onAnswer(option === answer)
                      }
                }
              >
                {option}
                <OptionMark mark={mark} />
              </button>
            )
          })}
        </div>
      </div>
      <div className="word-foot" />
    </>
  )
}

const WAVE = [8, 16, 22, 12, 18, 9]

/** 配對：左邊英文（聽力配對為發音）、右邊中文，先點哪一邊都可以。 */
export function PairQuestion({
  kind,
  words,
  silent,
  onSpeechError,
  onAnswer,
}: QuestionProps) {
  const hear = kind === 'hear'
  const [left] = useState(() => shuffle(words))
  const [right] = useState(() => {
    let list = shuffle(words)
    // 不要剛好左右都排在同一列
    while (list.every((word, i) => word === left[i])) list = shuffle(words)
    return list
  })
  const [picked, setPicked] = useState<string | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const [done, setDone] = useState<string[]>([])
  const [wrong, setWrong] = useState<string[]>([])
  const missed = useRef(false)

  // 配錯的紅色只閃一下就恢復，兩個都可以馬上再選
  useEffect(() => {
    if (wrong.length === 0) return
    const timer = setTimeout(() => setWrong([]), 600)
    return () => clearTimeout(timer)
  }, [wrong])

  const speak = (word: VocabularyQuestion): void => {
    setPlaying(word.id)
    const stop = (): void =>
      setPlaying((current) => (current === word.id ? null : current))
    speakEnglish(word.english, {
      rate: 0.85,
      onEnd: stop,
      onError: () => {
        stop()
        onSpeechError()
      },
    })
  }

  const pick = (side: 'l' | 'r', word: VocabularyQuestion): void => {
    const key = `${side}${word.id}`
    if (side === 'l' && (hear || !silent)) speak(word)
    setWrong([])
    if (picked === key) {
      // 聽力配對再點一次發音是重聽，不取消選取
      if (!hear || side === 'r') setPicked(null)
      return
    }
    if (!picked || picked[0] === side) {
      setPicked(key)
      return
    }
    setPicked(null)
    if (picked.slice(1) !== word.id) {
      missed.current = true
      setWrong([picked, key])
      playFeedbackSound(false)
      return
    }
    const next = [...done, word.id]
    setDone(next)
    playFeedbackSound(true, next.length)
    if (next.length === words.length) onAnswer(!missed.current)
  }

  const cell = (side: 'l' | 'r', word: VocabularyQuestion, i: number) => {
    const key = `${side}${word.id}`
    const matched = done.includes(word.id)
    const sound = hear && side === 'l'
    return (
      <button
        key={key}
        type="button"
        data-sound="none"
        className={
          matched
            ? 'matched'
            : wrong.includes(key)
              ? 'wrong'
              : picked === key
                ? 'selected'
                : undefined
        }
        disabled={matched}
        aria-pressed={picked === key}
        aria-label={sound ? `發音 ${i + 1}` : undefined}
        onClick={() => pick(side, word)}
      >
        {sound ? (
          <>
            <span className="material-symbols-rounded" aria-hidden="true">
              volume_up
            </span>
            <span
              className={`word-wave${playing === word.id ? ' playing' : ''}`}
              aria-hidden="true"
            >
              {WAVE.map((height, n) => (
                <i key={n} style={{ height }} />
              ))}
            </span>
          </>
        ) : side === 'l' ? (
          word.english
        ) : (
          word.chinese
        )}
      </button>
    )
  }

  return (
    <>
      <div className="question-content">
        <div className="word-pairs">
          {left.map((word, i) => (
            <React.Fragment key={word.id}>
              {cell('l', word, i)}
              {cell('r', right[i], i)}
            </React.Fragment>
          ))}
        </div>
      </div>
      <div className="word-foot" />
    </>
  )
}

/** 字母填空與字母重組：點字母方塊依序填入、點已填的格子移除，也可以拖動放入或調整順序。 */
export function TileQuestion(props: QuestionProps) {
  const {
    kind,
    words: [word],
    silent,
    onAnswer,
  } = props
  const [{ tiles, gaps, choices }] = useState(() =>
    buildPuzzle(word.english, kind === 'fill' ? 'fill' : 'build'),
  )
  // 每個要填的位置放了哪個方塊（choices 的索引）
  const [filled, setFilled] = useState<(number | null)[]>(() =>
    gaps.map(() => null),
  )
  const [hinted, setHinted] = useState(false)
  const [checked, setChecked] = useState(false)
  const { play } = useSpeech(word.english, props, !silent)
  const { view, drag, lineRef, comeFrom, start, isClick, ghostProps } =
    useTileDrag(filled, setFilled, {
      insert: kind === 'build',
      locked: checked,
    })

  const isRight = (gap: number): boolean => {
    const choice = filled[gap]
    return choice !== null && choices[choice] === tiles[gaps[gap]].text
  }
  const complete = !filled.includes(null)
  const solved = gaps.every((_, gap) => isRight(gap))

  const place = (choice: number, tile: HTMLElement): void => {
    if (!isClick()) return
    comeFrom(choice, tile.getBoundingClientRect())
    const gap = filled.indexOf(null)
    if (gap >= 0) setFilled(filled.map((c, i) => (i === gap ? choice : c)))
  }

  // 提示：填入下一個正確的字母，填錯的先換掉
  const hint = (): void => {
    const gap = gaps.findIndex((_, i) => !isRight(i))
    if (gap < 0) return
    const text = tiles[gaps[gap]].text
    const next = [...filled]
    let choice = choices.findIndex((c, i) => c === text && !next.includes(i))
    if (choice < 0) {
      // 需要的字母已經填在後面的格子，移過來
      const from = next.findIndex(
        (c, i) => i > gap && c !== null && choices[c] === text,
      )
      choice = next[from]!
      next[from] = null
    }
    next[gap] = choice
    setFilled(next)
    setHinted(true)
  }

  const check = (): void => {
    setChecked(true)
    onAnswer(solved, hinted)
    if (solved && !silent) setTimeout(play, 300)
  }

  const letters = tiles.every((tile) => tile.fixed || tile.text.length === 1)
  return (
    <>
      <div className="question-content">
        <div className="word-prompt">
          <strong>{word.chinese}</strong>
          <SpeakButton onClick={play} />
        </div>
        <div
          ref={lineRef}
          className={`word-line${letters ? ' letters' : ''}`}
          style={
            { '--tiles': Math.min(tiles.length, 9) } as React.CSSProperties
          }
        >
          {tiles.map((tile, i) => {
            const gap = gaps.indexOf(i)
            if (gap < 0)
              return (
                <span
                  key={i}
                  className={tile.text.trim() ? 'given' : 'given space'}
                >
                  {tile.text}
                </span>
              )
            const choice = view[gap]
            return (
              <button
                key={i}
                type="button"
                data-gap={gap}
                data-choice={choice ?? undefined}
                className={
                  choice === null
                    ? 'hole'
                    : checked
                      ? isRight(gap)
                        ? 'correct'
                        : 'wrong'
                      : choice === drag?.choice
                        ? 'holding'
                        : undefined
                }
                // 拖動中不能停用按鈕，否則收不到後續的觸控
                disabled={checked || (choice === null && !drag)}
                onPointerDown={(e) => choice !== null && start(e, choice)}
                aria-label={
                  choice === null
                    ? `第 ${i + 1} 格，尚未填入`
                    : checked
                      ? choices[choice]
                      : `移除 ${choices[choice]}`
                }
                onClick={() =>
                  isClick() &&
                  setFilled(filled.map((c, n) => (n === gap ? null : c)))
                }
              >
                {choice !== null && choices[choice]}
              </button>
            )
          })}
        </div>
        <div className="word-tiles">
          {choices.map((text, i) => (
            <button
              key={i}
              type="button"
              className={
                filled.includes(i) || drag?.choice === i ? 'used' : undefined
              }
              disabled={checked || (filled.includes(i) && !drag)}
              onPointerDown={(e) => !filled.includes(i) && start(e, i)}
              onClick={(e) => !filled.includes(i) && place(i, e.currentTarget)}
            >
              {text}
            </button>
          ))}
        </div>
        {drag &&
          createPortal(
            <div
              {...ghostProps}
              className="word-drag"
              style={{ width: drag.width, height: drag.height }}
              aria-hidden="true"
            >
              <span>{drag.text}</span>
            </div>,
            document.body,
          )}
      </div>
      <div className="word-foot">
        <button
          type="button"
          className="word-hint-btn"
          disabled={checked || solved}
          onClick={hint}
        >
          <span className="material-symbols-rounded" aria-hidden="true">
            lightbulb
          </span>
          提示
        </button>
        <button
          type="button"
          className="quiz-check-btn"
          data-sound="none"
          disabled={checked || !complete}
          onClick={check}
        >
          檢查
        </button>
      </div>
    </>
  )
}

/** 拼寫：看中文並聽發音，或只聽發音。輸入框放在上半部，不會被手機鍵盤蓋住。 */
export function SpellQuestion(props: QuestionProps) {
  const {
    kind,
    words: [word],
    active,
    silent,
    onAnswer,
  } = props
  const dict = kind === 'dict'
  const [input, setInput] = useState('')
  const [result, setResult] = useState<boolean | null>(null)
  // 第一次只差一個字母的時間；提醒後有一次修正的機會
  const [nearAt, setNearAt] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const { playing, play } = useSpeech(word.english, props, !silent)

  // 有實體鍵盤時直接聚焦；手機由使用者點輸入框，鍵盤才不會突然彈出來
  useEffect(() => {
    if (!active || !window.matchMedia('(hover: hover)').matches) return
    const timer = setTimeout(
      () => inputRef.current?.focus({ preventScroll: true }),
      380,
    )
    return () => clearTimeout(timer)
  }, [active])

  const submit = (event: React.FormEvent): void => {
    event.preventDefault()
    if (result !== null || !input.trim()) return
    // 只聽發音時要拼這個單字；看中文時，意思相同的其他英文也算對
    const target = dict ? { ...word, sameMeaning: undefined } : word
    const right = isSpelledRight(input, target)
    // 剛提醒就連按第二下，不當成修正後的答案
    if (nearAt && event.timeStamp - nearAt < 600) return
    if (!right && !nearAt && isNearlySpelled(input, target)) {
      setNearAt(event.timeStamp)
      inputRef.current?.focus({ preventScroll: true })
      return
    }
    setResult(right)
    inputRef.current?.blur()
    onAnswer(right, nearAt > 0, input)
    if (right && !dict && !silent) setTimeout(play, 300)
  }

  return (
    <form className="question-content word-spell" onSubmit={submit}>
      <div className="word-prompt">
        {dict ? (
          <PlayButton playing={playing} onClick={play} label="播放發音" />
        ) : (
          <>
            <strong>{word.chinese}</strong>
            <SpeakButton onClick={play} />
          </>
        )}
      </div>
      <input
        ref={inputRef}
        type="text"
        aria-label="輸入英文單字"
        placeholder="輸入英文單字"
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        className={
          result === null
            ? nearAt
              ? 'near'
              : undefined
            : result
              ? 'correct'
              : 'wrong'
        }
        readOnly={result !== null}
        value={input}
        onChange={(event) => setInput(event.target.value)}
      />
      <p className="word-near" role="status">
        {nearAt > 0 && result === null && '很接近了，請再檢查一次拼字。'}
      </p>
      <button
        type="submit"
        className="quiz-check-btn"
        data-sound="none"
        disabled={result !== null || !input.trim()}
      >
        檢查
      </button>
    </form>
  )
}
