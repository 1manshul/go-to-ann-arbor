# The game's native host for Windows on the public GDK (Gaming.Desktop.x64). NOT YET BUILT: written on a Mac with no
# Windows toolchain to hand; expect to fix small things on the first build. From a "x64 Native Tools" prompt:
#   winget install Microsoft.Gaming.GDK        (the public GDK; its licence is Microsoft's, nothing of it is kept here)
#   cmake -S native/host/win -B build/win -G Ninja -DCMAKE_BUILD_TYPE=Release
#   cmake --build build/win
# then put Mesa's GLon12 beside GoToAnnArbor.exe (opengl32.dll, libgallium_wgl.dll, dxil.dll: MIT, from a Mesa build
# with -Dgallium-drivers=d3d12, or the mesa-dist-win releases) and the game's Web folder and native/host as /Web and /host.
cmake_minimum_required(VERSION 3.24)
project(GoToAnnArbor C CXX)
set(CMAKE_C_STANDARD 11)
set(CMAKE_CXX_STANDARD 17)
include(FetchContent)
# QuickJS-ng (MIT): the JavaScript engine, interpreting. See ../README.md for what replaces it for speed.
FetchContent_Declare(quickjs GIT_REPOSITORY https://github.com/quickjs-ng/quickjs.git GIT_TAG v0.18.0)
# miniz (MIT): gzip for the game's packed data
FetchContent_Declare(miniz GIT_REPOSITORY https://github.com/richgel999/miniz.git GIT_TAG 3.0.2)
FetchContent_MakeAvailable(quickjs miniz)

find_package(Python3 REQUIRED)
add_custom_command(OUTPUT ${CMAKE_CURRENT_SOURCE_DIR}/../core/gl_win32_names.h
  COMMAND Python3::Interpreter ${CMAKE_CURRENT_SOURCE_DIR}/gen_gl_names.py DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/../core/gl_win32.h)

add_executable(GoToAnnArbor WIN32
  ../core/host.c ../core/webgl2_gl.c ../core/platform_win32.c ../core/gl_win32_names.h
  main_gdk.cpp input_gameinput.cpp audio_xaudio2.cpp save_xgamesave.cpp)
target_compile_definitions(GoToAnnArbor PRIVATE HOST_NO_MAIN _CRT_SECURE_NO_WARNINGS)
target_include_directories(GoToAnnArbor PRIVATE ../core)
# the GDK's headers and libraries (GameDK environment variable, set by its installer): the Gaming Runtime and GameInput
set(GDK "$ENV{GameDK}" CACHE PATH "the GDK's folder")
file(GLOB GDK_EDITION LIST_DIRECTORIES true "${GDK}/[0-9]*")
list(SORT GDK_EDITION ORDER DESCENDING)
list(GET GDK_EDITION 0 GDK_LATEST)
target_include_directories(GoToAnnArbor PRIVATE "${GDK_LATEST}/GRDK/GameKit/Include")
target_link_directories(GoToAnnArbor PRIVATE "${GDK_LATEST}/GRDK/GameKit/Lib/amd64")
target_link_libraries(GoToAnnArbor PRIVATE qjs miniz xgameruntime gameinput opengl32 xaudio2 user32 gdi32)
configure_file(MicrosoftGame.config ${CMAKE_CURRENT_BINARY_DIR}/MicrosoftGame.config COPYONLY)
