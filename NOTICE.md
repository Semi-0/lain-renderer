# Source provenance

The renderer derives from Conrad Barski's Vijual. The upstream project marks
its code GPLv3. This repository distributes the renderer source under
GPL-3.0-only and includes the full GNU General Public License version 3.
[Vijual source and license](https://github.com/drcode/vijual/blob/4482882baf9fc657d09629b8235ceb10dfe64d32/README).

Lain contributors customized the layout and drawing code. The source passed
through the Datalog Research tree at `a2ee9d383cd31937ca922f9c805b4c90c22e4915`
and the Wired tree at `ae37e7455dffeb22f72fc1fe284dc1cb7db17b11`. Lain Runtime
imported the renderer in `b126358abd110f12bf0d53c26e76618565994038`.
[Runtime import](https://github.com/Semi-0/lain-runtime-clojure/commit/b126358abd110f12bf0d53c26e76618565994038).

The extracted renderer tree matches runtime revision
`6a74edf506b446ca83dda78681a9b1365eae02a5`, with an updated attribution header
in `vijual.clj`. The same layout and drawing code is present at published
runtime revision `14258b9c5b80815738035a8a3ea628ae4ca51919`. The standalone EDN
entry point replaces the former terminal adapter as the renderer's public
entry point. [Previous runtime source](https://github.com/Semi-0/lain-runtime-clojure/tree/14258b9c5b80815738035a8a3ea628ae4ca51919/src/propagators/tui/graph).

The source checkout uses a separately installed Clojure CLI and resolves
`org.clojure/clojure` version `1.12.4`. Clojure retains its EPL-1.0 terms.
This package contains renderer source and a launcher. A future self-contained
distribution that includes a Clojure runtime or a JRE needs its own review.
[Clojure 1.12.4 license](https://github.com/clojure/clojure/blob/clojure-1.12.4/epl-v10.html).
