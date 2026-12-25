import autoprefixer from 'autoprefixer'
import tailwindcss from 'tailwindcss'

const pressOnTouch = {
  postcssPlugin: 'press-on-touch',
  OnceExit(root, { AtRule }) {
    const rules = []
    root.walkRules(/:hover/, rule => { rules.push(rule) })
    for (const rule of rules) {
      const press = rule.clone({ selector: rule.selector.replaceAll(':hover', ':active') })
      const touch = new AtRule({ name: 'media', params: '(hover: none)', nodes: [press] })
      const mouse = new AtRule({ name: 'media', params: '(hover: hover)', nodes: [rule.clone()] })
      rule.replaceWith(mouse, touch)
    }
  },
}

export default { plugins: [tailwindcss, pressOnTouch, autoprefixer] }
