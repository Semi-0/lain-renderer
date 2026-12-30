import { changeset, parse, View } from 'vega';
import { expressionInterpreter } from 'vega-interpreter';

window.lainCharts = {
  changeset,
  mount(container, spec) {
    return new View(parse(spec, null, { ast: true }), {
      container,
      expr: expressionInterpreter,
      renderer: 'svg',
      hover: true
    });
  }
};
