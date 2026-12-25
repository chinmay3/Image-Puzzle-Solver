CXX ?= c++
ifeq ($(shell uname -m),arm64)
NATIVE = -mcpu=native
else
NATIVE = -march=native
endif

solve: solve.cpp solver.h
	$(CXX) -O3 $(NATIVE) -std=c++17 -Wall -pthread solve.cpp -o solve

test: solve
	python3 tests/test_solver.py

bench: solve
	python3 bench/run_bench.py

clean:
	rm -rf solve bench/generated

.PHONY: test bench clean
