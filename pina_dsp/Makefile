CXX = g++
CXXFLAGS = -std=c++17 -O2 -Wall -Wextra
TARGET = mezcla
SRCS = mezcla.cpp

all: $(TARGET)

$(TARGET): $(SRCS)
	$(CXX) $(CXXFLAGS) $(SRCS) -o $(TARGET)

run: $(TARGET)
	./$(TARGET)

clean:
	rm -f $(TARGET)

.PHONY: all run clean
