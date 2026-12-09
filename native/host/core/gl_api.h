// The OpenGL the WebGL 2 binding (webgl2_gl.c) is written against: OpenGL ES 3.0's functions, which a desktop OpenGL
// 3.3+/4.x context also has. On a Mac that is the system's OpenGL 4.1 core (development); on Windows and under the
// GDK it is Mesa's GLon12 (OpenGL on Direct3D 12), loaded through gl_win32.h's function table.
#pragma once
#if defined(__APPLE__)
#  define GL_SILENCE_DEPRECATION 1
#  include <OpenGL/gl3.h>
#  include <OpenGL/gl3ext.h>
#  define GL_API_DESKTOP_CORE 1          // shaders arrive as "#version 300 es" and are given a desktop header
#  define GL_API_GLSL_VERSION "#version 410 core\n"
#elif defined(_WIN32)
#  include "gl_win32.h"
#else
#  include <GLES3/gl3.h>
#endif

// made current by the platform before any call; the size is the canvas's
int gl_platform_create(int width, int height);       // 1 when a context is current
void gl_platform_present(void);                      // show the default framebuffer (a window's swap; nothing when offscreen)
