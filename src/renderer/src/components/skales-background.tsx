import { onIpc } from '@renderer/utils/ipc'
import { memo, useEffect, useState } from 'react'

// Positions are percentages of the window. Small independent SVGs keep dots round
// and lines crisp on wide screens without redrawing a window-sized canvas.
const clusters = [
  [15, 11, 0, 0],
  [35, 18, 1, -32],
  [57, 2, 2, 15],
  [78, 13, 1, 150],
  [94, 21, 0, 39],
  [12, 35, 2, 105],
  [27, 47, 1, 12],
  [91, 44, 4, 17],
  [15, 67, 3, -18],
  [45, 70, 1, 110],
  [94, 73, 2, -15],
  [77, 89, 0, 180],
  [8, 94, 1, -43],
  [34, 96, 2, 65],
  [68, 96, 1, -30],
  [21, 21, 5, 0],
  [82, 29, 5, 0],
  [12, 51, 5, 0],
  [42, 8, 5, 0],
  [91, 88, 5, 0],
  [21, 85, 5, 0]
] as const

const shapes: [number, number][][] = [
  [
    [12, 69],
    [36, 16],
    [102, 52],
    [12, 69]
  ],
  [
    [29, 55],
    [81, 60]
  ],
  [
    [2, 23],
    [51, 56],
    [108, 48]
  ],
  [
    [38, 0],
    [52, 69],
    [104, 79],
    [30, 82],
    [4, 117],
    [52, 69],
    [30, 82],
    [38, 0]
  ],
  [
    [17, 8],
    [42, 76],
    [94, 106],
    [108, 44],
    [42, 76]
  ],
  [[60, 60]]
]

export const SkalesBackground = memo(function SkalesBackground({
  animated
}: {
  animated: boolean
}) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    let pending = true
    const detach = onIpc<[boolean]>('window-visibility', (shown) => {
      pending = false
      setVisible(shown)
    })
    void window.electron.ipcRenderer.invoke('windowIsVisible').then((shown) => {
      if (pending) setVisible(shown)
    })
    return () => {
      pending = false
      detach()
    }
  }, [])

  return (
    <div
      aria-hidden="true"
      className="skales-sky pointer-events-none absolute inset-0 overflow-hidden"
      data-moving={animated && visible}
    >
      {clusters.map(([x, y, shape, angle], index) => {
        const points = shapes[shape]
        return (
          <svg
            key={`${x}-${y}`}
            viewBox="0 0 120 120"
            className="absolute"
            style={{
              left: x + '%',
              top: y + '%',
              rotate: angle + 'deg',
              animationDuration: 19 + ((index * 7) % 13) + 's',
              animationDelay: -(index * 5.3) + 's'
            }}
          >
            <polyline
              points={points.map((point) => point.join(',')).join(' ')}
              stroke="currentColor"
              strokeWidth="0.9"
              strokeOpacity="0.22"
              fill="none"
            />
            {points
              .filter(([x, y], i) => points.findIndex(([a, b]) => x === a && y === b) === i)
              .map(([cx, cy], i) => (
                <circle
                  key={`${cx}-${cy}`}
                  cx={cx}
                  cy={cy}
                  r={[2.1, 1.45, 1.2, 1.75][(i + index) % 4]}
                  fill="currentColor"
                  opacity={[0.98, 0.65, 0.44][(index + i) % 3]}
                />
              ))}
          </svg>
        )
      })}
    </div>
  )
})
