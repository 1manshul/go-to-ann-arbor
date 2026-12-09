// OpenGL on Windows and under the GDK: Mesa's GLon12 (OpenGL on Direct3D 12, MIT), whose opengl32.dll is shipped beside
// the program. WGL gives only OpenGL 1.1 by name; everything newer is fetched once into this table.
// NOT YET COMPILED: written on a Mac with no Windows toolchain to hand. See ../README.md.
#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <GL/gl.h>
#include <stddef.h>
#include <stdint.h>

typedef char GLchar; typedef ptrdiff_t GLintptr; typedef ptrdiff_t GLsizeiptr; typedef struct __GLsync *GLsync; typedef uint64_t GLuint64;

// constants past OpenGL 1.1 that webgl2_gl.c names
#define GL_FRAMEBUFFER 0x8D40
#define GL_READ_FRAMEBUFFER 0x8CA8
#define GL_DRAW_FRAMEBUFFER 0x8CA9
#define GL_RENDERBUFFER 0x8D41
#define GL_FRAMEBUFFER_BINDING 0x8CA6
#define GL_DRAW_FRAMEBUFFER_BINDING 0x8CA6
#define GL_READ_FRAMEBUFFER_BINDING 0x8CAA
#define GL_RENDERBUFFER_BINDING 0x8CA7
#define GL_COLOR_ATTACHMENT0 0x8CE0
#define GL_DEPTH_STENCIL_ATTACHMENT 0x821A
#define GL_DEPTH24_STENCIL8 0x88F0
#define GL_RGBA8 0x8058
#define GL_RG 0x8227
#define GL_RG_INTEGER 0x8228
#define GL_RGB_INTEGER 0x8D98
#define GL_RGBA_INTEGER 0x8D99
#define GL_HALF_FLOAT 0x140B
#define GL_UNSIGNED_SHORT_5_6_5 0x8363
#define GL_UNSIGNED_SHORT_4_4_4_4 0x8033
#define GL_UNSIGNED_SHORT_5_5_5_1 0x8034
#define GL_SHADER_TYPE 0x8B4F
#define GL_LINK_STATUS 0x8B82
#define GL_VALIDATE_STATUS 0x8B83
#define GL_DELETE_STATUS 0x8B80
#define GL_INFO_LOG_LENGTH 0x8B84
#define GL_QUERY_RESULT_AVAILABLE 0x8867
#define GL_NUM_EXTENSIONS 0x821D

// every function past OpenGL 1.1 the binding calls: X(return type, name, parameters)
#define GL_FUNCTIONS(X) \
  X(void, glGenFramebuffers, (GLsizei, GLuint *)) X(void, glDeleteFramebuffers, (GLsizei, const GLuint *)) X(void, glBindFramebuffer, (GLenum, GLuint)) \
  X(void, glGenRenderbuffers, (GLsizei, GLuint *)) X(void, glDeleteRenderbuffers, (GLsizei, const GLuint *)) X(void, glBindRenderbuffer, (GLenum, GLuint)) \
  X(void, glRenderbufferStorage, (GLenum, GLenum, GLsizei, GLsizei)) X(void, glRenderbufferStorageMultisample, (GLenum, GLsizei, GLenum, GLsizei, GLsizei)) \
  X(void, glFramebufferRenderbuffer, (GLenum, GLenum, GLenum, GLuint)) X(void, glFramebufferTexture2D, (GLenum, GLenum, GLenum, GLuint, GLint)) \
  X(void, glFramebufferTextureLayer, (GLenum, GLenum, GLuint, GLint, GLint)) X(GLenum, glCheckFramebufferStatus, (GLenum)) \
  X(void, glBlitFramebuffer, (GLint, GLint, GLint, GLint, GLint, GLint, GLint, GLint, GLbitfield, GLenum)) X(void, glDrawBuffers, (GLsizei, const GLenum *)) \
  X(void, glDepthRangef, (GLfloat, GLfloat)) X(void, glClearDepthf, (GLfloat)) X(void, glBlendFuncSeparate, (GLenum, GLenum, GLenum, GLenum)) \
  X(void, glBlendEquation, (GLenum)) X(void, glBlendEquationSeparate, (GLenum, GLenum)) X(void, glBlendColor, (GLfloat, GLfloat, GLfloat, GLfloat)) \
  X(void, glStencilFuncSeparate, (GLenum, GLenum, GLint, GLuint)) X(void, glStencilOpSeparate, (GLenum, GLenum, GLenum, GLenum)) X(void, glStencilMaskSeparate, (GLenum, GLuint)) \
  X(void, glSampleCoverage, (GLfloat, GLboolean)) X(void, glClearBufferfv, (GLenum, GLint, const GLfloat *)) X(void, glClearBufferiv, (GLenum, GLint, const GLint *)) \
  X(void, glClearBufferuiv, (GLenum, GLint, const GLuint *)) X(void, glClearBufferfi, (GLenum, GLint, GLfloat, GLint)) \
  X(void, glGenBuffers, (GLsizei, GLuint *)) X(void, glDeleteBuffers, (GLsizei, const GLuint *)) X(void, glBindBuffer, (GLenum, GLuint)) \
  X(void, glBindBufferBase, (GLenum, GLuint, GLuint)) X(void, glBindBufferRange, (GLenum, GLuint, GLuint, GLintptr, GLsizeiptr)) \
  X(void, glBufferData, (GLenum, GLsizeiptr, const void *, GLenum)) X(void, glBufferSubData, (GLenum, GLintptr, GLsizeiptr, const void *)) \
  X(void, glCopyBufferSubData, (GLenum, GLenum, GLintptr, GLintptr, GLsizeiptr)) \
  X(void, glGenVertexArrays, (GLsizei, GLuint *)) X(void, glDeleteVertexArrays, (GLsizei, const GLuint *)) X(void, glBindVertexArray, (GLuint)) \
  X(void, glEnableVertexAttribArray, (GLuint)) X(void, glDisableVertexAttribArray, (GLuint)) \
  X(void, glVertexAttribPointer, (GLuint, GLint, GLenum, GLboolean, GLsizei, const void *)) X(void, glVertexAttribIPointer, (GLuint, GLint, GLenum, GLsizei, const void *)) \
  X(void, glVertexAttribDivisor, (GLuint, GLuint)) X(void, glDrawArraysInstanced, (GLenum, GLint, GLsizei, GLsizei)) \
  X(void, glDrawElementsInstanced, (GLenum, GLsizei, GLenum, const void *, GLsizei)) X(void, glDrawRangeElements, (GLenum, GLuint, GLuint, GLsizei, GLenum, const void *)) \
  X(GLuint, glCreateShader, (GLenum)) X(void, glDeleteShader, (GLuint)) X(void, glShaderSource, (GLuint, GLsizei, const GLchar *const *, const GLint *)) \
  X(void, glCompileShader, (GLuint)) X(void, glGetShaderiv, (GLuint, GLenum, GLint *)) X(void, glGetShaderInfoLog, (GLuint, GLsizei, GLsizei *, GLchar *)) \
  X(GLuint, glCreateProgram, (void)) X(void, glDeleteProgram, (GLuint)) X(void, glAttachShader, (GLuint, GLuint)) X(void, glDetachShader, (GLuint, GLuint)) \
  X(void, glLinkProgram, (GLuint)) X(void, glValidateProgram, (GLuint)) X(void, glUseProgram, (GLuint)) X(void, glGetProgramiv, (GLuint, GLenum, GLint *)) \
  X(void, glGetProgramInfoLog, (GLuint, GLsizei, GLsizei *, GLchar *)) X(GLint, glGetUniformLocation, (GLuint, const GLchar *)) \
  X(GLint, glGetAttribLocation, (GLuint, const GLchar *)) X(void, glBindAttribLocation, (GLuint, GLuint, const GLchar *)) \
  X(GLuint, glGetUniformBlockIndex, (GLuint, const GLchar *)) X(void, glUniformBlockBinding, (GLuint, GLuint, GLuint)) \
  X(void, glGetActiveUniform, (GLuint, GLuint, GLsizei, GLsizei *, GLint *, GLenum *, GLchar *)) X(void, glGetActiveAttrib, (GLuint, GLuint, GLsizei, GLsizei *, GLint *, GLenum *, GLchar *)) \
  X(void, glUniform1i, (GLint, GLint)) X(void, glUniform1ui, (GLint, GLuint)) X(void, glUniform1f, (GLint, GLfloat)) X(void, glUniform2f, (GLint, GLfloat, GLfloat)) \
  X(void, glUniform3f, (GLint, GLfloat, GLfloat, GLfloat)) X(void, glUniform4f, (GLint, GLfloat, GLfloat, GLfloat, GLfloat)) \
  X(void, glUniform1fv, (GLint, GLsizei, const GLfloat *)) X(void, glUniform2fv, (GLint, GLsizei, const GLfloat *)) X(void, glUniform3fv, (GLint, GLsizei, const GLfloat *)) \
  X(void, glUniform4fv, (GLint, GLsizei, const GLfloat *)) X(void, glUniform1iv, (GLint, GLsizei, const GLint *)) X(void, glUniform2iv, (GLint, GLsizei, const GLint *)) \
  X(void, glUniform3iv, (GLint, GLsizei, const GLint *)) X(void, glUniform4iv, (GLint, GLsizei, const GLint *)) \
  X(void, glUniformMatrix2fv, (GLint, GLsizei, GLboolean, const GLfloat *)) X(void, glUniformMatrix3fv, (GLint, GLsizei, GLboolean, const GLfloat *)) \
  X(void, glUniformMatrix4fv, (GLint, GLsizei, GLboolean, const GLfloat *)) \
  X(void, glActiveTexture, (GLenum)) X(void, glTexStorage2D, (GLenum, GLsizei, GLenum, GLsizei, GLsizei)) X(void, glTexStorage3D, (GLenum, GLsizei, GLenum, GLsizei, GLsizei, GLsizei)) \
  X(void, glGenerateMipmap, (GLenum)) X(void, glTexSubImage3D, (GLenum, GLint, GLint, GLint, GLint, GLsizei, GLsizei, GLsizei, GLenum, GLenum, const void *)) \
  X(void, glCompressedTexSubImage2D, (GLenum, GLint, GLint, GLint, GLsizei, GLsizei, GLenum, GLsizei, const void *)) \
  X(void, glGenSamplers, (GLsizei, GLuint *)) X(void, glDeleteSamplers, (GLsizei, const GLuint *)) X(void, glBindSampler, (GLuint, GLuint)) \
  X(void, glSamplerParameteri, (GLuint, GLenum, GLint)) X(void, glSamplerParameterf, (GLuint, GLenum, GLfloat)) \
  X(GLsync, glFenceSync, (GLenum, GLbitfield)) X(GLenum, glClientWaitSync, (GLsync, GLbitfield, GLuint64)) X(void, glDeleteSync, (GLsync)) \
  X(void, glGenQueries, (GLsizei, GLuint *)) X(void, glDeleteQueries, (GLsizei, const GLuint *)) X(void, glBeginQuery, (GLenum, GLuint)) X(void, glEndQuery, (GLenum)) \
  X(void, glGetQueryObjectuiv, (GLuint, GLenum, GLuint *)) X(const GLubyte *, glGetStringi, (GLenum, GLuint))

#define GL_DECLARE(ret, name, params) extern ret (APIENTRY *aa_##name) params;
GL_FUNCTIONS(GL_DECLARE)
#undef GL_DECLARE
#ifndef GL_WIN32_NO_RENAME
#define glGenFramebuffers aa_glGenFramebuffers
// (the rest are renamed the same way by gl_win32_names.h, generated from GL_FUNCTIONS: `python3 win/gen_gl_names.py`)
#include "gl_win32_names.h"
#endif
