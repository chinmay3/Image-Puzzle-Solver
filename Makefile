CXX ?= c++
ifeq ($(shell uname -m),arm64)
NATIVE = -mcpu=native
else
NATIVE = -march=native
endif

solve: solve.cpp solver.h
	$(CXX) -O3 $(NATIVE) -std=c++17 -Wall -pthread solve.cpp -o solve

# The browser version (needs Emscripten): makes web/puzzle.js and web/puzzle.wasm
web: web.cpp solver.h
	mkdir -p web
	em++ -O3 -msimd128 -std=c++17 web.cpp -o web/puzzle.js -sMODULARIZE -sEXPORT_NAME=PuzzleSolver -sENVIRONMENT=worker,node \
		-sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=4GB -sFILESYSTEM=0 -sEXPORTED_FUNCTIONS=_malloc,_free -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPF64

test: solve
	python3 tests/test_solver.py

bench: solve
	python3 bench/run_bench.py

clean:
	rm -rf solve web bench/generated

.PHONY: web test bench clean
