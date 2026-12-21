// Adapted from @fancy/animated-gradient-with-svg, Daniel Petho (MIT, see LICENSE.txt).
// Percentages keep the composition stable through hydration and resizing.
const positions = [
  [-9, -19],
  [45, 39],
  [68, -23],
  [1, 68],
]
export function AnimatedGradient({
  colors = ["var(--primary)", "#6c9ffb", "#a078ff", "#45d9be"],
  speed = 18,
}: {
  colors?: string[]
  speed?: number
}) {
  return (
    <div aria-hidden="true" className="fancy-gradient">
      {colors.map((color, index) => {
        const [left, top] = positions[index % positions.length]
        return (
          <svg
            key={index}
            viewBox="0 0 100 100"
            style={{
              left: left + "%",
              top: top + "%",
              animationDuration: speed + "s",
              animationDelay: (-speed * index) / 4 + "s",
            }}
          >
            <circle cx="50" cy="50" r="48" fill={color} />
          </svg>
        )
      })}
    </div>
  )
}
