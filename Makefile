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

# The same solver with OpenMP doing the threading. On a Mac: brew install libomp
ifeq ($(shell uname -s),Darwin)
OMP = -Xpreprocessor -fopenmp -I$(shell brew --prefix libomp)/include -L$(shell brew --prefix libomp)/lib -lomp
else
OMP = -fopenmp
endif

solve_openmp: solve.cpp solver.h
	$(CXX) -O3 $(NATIVE) -std=c++17 -Wall -pthread -DPUZZLE_OPENMP solve.cpp -o solve_openmp $(OMP)

compare: solve solve_openmp
	python3 bench/compare_threading.py

test: solve
	python3 tests/test_solver.py

bench: solve
	python3 bench/run_bench.py

clean:
	rm -rf solve solve_openmp web bench/generated

.PHONY: web compare test bench clean
