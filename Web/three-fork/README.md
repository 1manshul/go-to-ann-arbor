# three-fork

A copy of three.js r187's three.webgpu.js, three.tsl.js and three.core.js, as Lamp ships them in `Web/three/`, with
changes for drawing a city of ~1,200 objects a frame faster. The import map in `index.html` points `three`,
`three/webgpu` and `three/tsl` here; the addons still come from `Web/three/addons/` and import three through the map,
so they get these files too. `Web/three/` itself is left as Lamp ships it (Lamp rewrites it on update).

The first commit that adds this folder is the stock copy, byte for byte; every change after it is a diff against
stock. `three-fork.patch` beside this file is that whole diff (`diff -u` of `Web/three` against this folder).

The native hosts (`native/host`) still load `Web/three/`.
