---
title: Golang
index: false
icon: logos:go
article: false
timeline: false
date: 2026-04-01
---

[本页PDF](/pdfs/me/formulaic/go.pdf)



## 八股

### Go

相较于其它语言的优势

- 直接编译成二进制文件，不依赖JVM、python解释器等
- 并发模型高效，协程是用户态轻量线程
- 自动垃圾回收，无需C++那样需要进行内存管理
- 简化了异步编程，提高开发效率


**for** 

使用 for range 的时候，变量的内存地址在 1.22 之前不发生变化，但是在 1.22 之后会发生变化，**每次迭代都会重新生成迭代变量**

**unsafe.Pointer**

Go 的通用指针类型，可以和任意类型的指针相互转换，其不受 GC 类型约束但受 GC 追踪，但普通指针受 GC 管理和类型约束

unsafe.Pointer 和 uintptr 可以相互转换，因为普通指针不能做算术运算，但 uintptr 可以。unsafe.Pointer 指向的内存不会被错误回收，而 uintptr 只是一个整数，GC 无法把他解析成内存地址，即使其存储着对象 X 的地址，对象 X 也可能被回收

### Channel

**CSP模型**：**Go中不通过共享内存通信，而是通过通信实现内存共享**

**注意**

- 给一个`nil`的通道发送数据，会造成**永久阻塞**
- 从一个`nil`的通道获取数据，会造成**永久阻塞**
- 关闭一个为`nil`的通道，会**引起`panic`**
- 重复关闭通道，会**引起`panic`**
- 给一个关闭的通道发送数据，会**引起`panic`**
- 从一个关闭的通道接收数据，**如果缓冲区为空，返回零值**
- 已关闭但缓冲区还有数据，可以正常接收

**如何优雅关闭chan**

- 统一由发送者关闭
- 如果有多个发送者，创建一个`stopCh`，关闭时使用`stopCh`通知所有发送者


**chan关闭时会发生什么**

- 检查 chan 是否为nil
- 获取锁
- 检查 chan 是否已经关闭
- 将 closed 设置为1
- 唤醒接收队列的G
- 唤醒发送队列的G

#### hchan结构体

`chan`的底层实现，本质上是**带锁的环形队列**

- 核心结构
  - `qcount`：当前队列中剩余的元素个数
  - `dataqsiz`：环形队列的长度
  - `closed`：标识通道是否关闭
  - `sendq`：**发送等待队列**，因缓冲区满而阻塞的`Goroutine`，双向链表
  - `recvq`：**接收等待队列**，因缓冲区空而阻塞的`Goroutine`，双向链表
  - `lock`：**互斥锁**，保证`Channel`操作的原子性，实现 `Channel`线程安全

**Ring Buffer**（环形队列）

- 环形缓冲区，缓存写入的数据
- 维护两个指针，`recvx`与`sendx`
  - `recvx`：指向缓冲区中未被读取的第一个数据
  - `sendx`：指向缓冲区中新数据插入的位置

**sendq/recvq**

- 双向链表
- 存储的不是原始协程G，是封装后的结构体`sudog`

**sudog**：是 Go runtime 内部维护协程等待状态的核心数据结构

- 协程本身
- 前驱和后继指针，指向别的sudog
- 数据指针，通道发送或接收的数据的地址
- 关联的channel

**gopark/goready**

- `gopark`：让协程休眠
  - 将当前协程的状态从 `_Grunning`改为 `_Gwaiting`
  - 将当前协程从M上剥离下来
  - 让M去执行其它协程
- `goready`：让协程复活
  - 让被阻塞的协程的状态从 `_Gwaiting` 改为 `_Grunnable`
  - 让这个协程重新回到P的本地队列

**调度逻辑**

- 发送数据
  - **阻塞挂起**：缓冲区已满且无接收者
    - 协程G1被包装成`sudog`结构体，存入`sendq`双向链表
    - 执行`gopark`方法，G1进入休眠，告诉M去执行其它G
  - **直接发送**：有接收者等待
    - 此时`recvq`不为空，G2在等待
    - 协程G1直接绕过缓冲区，将数据直接拷贝到G2的栈空间
    - 对G2调用`goready`方法，唤醒G2
  - **存入缓冲区**：缓冲区未满
    - 协程G1直接把数据拷贝到缓冲区的`sendx`位置
- 接收数据
  - **阻塞挂起**：缓冲区为空且无发送者
    - 协程G2被包装成`sudog`结构体，存入`recvq`双向链表
    - 调用 `gopark` 方法，G2 进入等待状态，通知M去执行P里的其它协程
  - **直接接收**：缓冲区为空且有发送者**（无缓冲通道）**
    - 接收者G2发现`sendq`有节点，直接把数据拷贝到自己的栈空间中
    - 对等待者G1调用`goready`方法
  - **缓冲满时接收**：缓冲区已满且发送者在队列中等待
    - 接收者从`buf`取走`recvx`位置上的数据
    - 接收者发现`sendq`有G1阻塞，顺手把G1的数据放到`buf`里面
    - 对G1调用`goready`方法
  - **从缓冲区接收**：缓冲区未满且无发送者
    - 接收者从`buf`取走`recvx`位置上的数据
    - 接收者继续执行代码


**环形缓冲区存储百万级别的数据的影响**

- 一次性分配大块内存，内存压力大
- GC效率变低

### make与new

**new**

- 创建一个**类型**的实例，并返回新分配地址的**指针**
- 使用`new`来分配空间，传入的参数是**类型**

**make**

- 给`slice`、`map`、`chan`等引用类型进行初始化，然后返回**初始化后的值**

### 值接收器与指针接收器

如下所示

```go
type Person struct {
    Name string
}

// 值接收器
func (p person) setName(newName string){
    p.Name = newName
}


// 指针接收器
func(p *person) getName(newName string){
    p.Name = newName
}
```

值接收器传进去的是原值的一份副本，方法里的修改外面看不到；指针接收器传进去的是原值的内存地址，方法里的修改外面可以看见

具体选择何种方式需要考虑是否需要修改原值，结构体大小等因素


### recover、panic与defer

panic函数被调用后，当前函数剩余代码不再执行，执行 defer，并把 panic 传递给调用者，直到 goroutine 的顶层


recover不能跨 goroutine 捕获 panic，每个协程都有独立的调用栈和panic状态

且recover必须在**defer函数**中**直接**被调用，以下做法是错误的

```go
// 错误示范：间接调用
func main() {
    defer func() {
        printRecover() // 这里调用了一个包装函数
    }()
    panic("boom")
}

func printRecover() {
    r := recover() // 这里的 recover 不是被 defer 直接调用的
    fmt.Println(r) // 输出 <nil>，因为捕获失败
}
```

defer语句注册时，**参数立即求值，但函数体延迟到所在函数返回前才执行**，且defer是先进后出的，执行在 **return 语句给返回值赋值之后、函数真正返回给调用者之前**，也就是说 defer 改不了**匿名返回值**，但可以改**命名返回值**


```go
func demo() {
    x := 1

    // 情况 A：defer + 普通函数调用（参数）
    defer fmt.Println("A:", x)   // x 在这里"注册时"就被求值，锁定为 1

    // 情况 B：defer + 闭包（捕获变量）
    defer func() {
        fmt.Println("B:", x)     // 不立即求值，执行时才去读 x
    }()

    x = 2   // 修改 x
}
// 输出顺序（defer 后进先出）：
// B: 2
// A: 1
```

**如果函数使用了命名返回值，defer中修改返回值会影响结果，如果使用匿名返回值，则不会修改结果**

**for里面滥用defer**：defer 不会在每轮循环结束时执行，而是全部堆积到函数返回时才执行

- 导致资源泄漏
- 导致内存暴涨，每执行一次 defer，协程上就会分配一个结构体
- 锁无法及时释放




### nil

接口底层结构

- `_type`：动态类型
- `data`：动态数据指针

**只有 type 和 data 两者全都为 nil，接口才等于 nil**

如下所示

```go
type MyError struct{}
func (m *MyError) Error() string { return "err" }

func foo() error {
    var err *MyError = nil   // err：指针变量，值是 nil（*MyError 类型的nil）
    return err               // 返回 err，把它塞进 error 接口
}

func main() {
    if foo() != nil {
        println("会走进这里！") // 重点！明明里面的值是nil，接口却不等于nil
    }
}

```



### context

**主要作用**：实现**并发协调**以及对**goroutine的生命周期控制**

**主要解决三个问题：**超时控制、取消信号传播和请求级数据传递

- **并发安全**，内部通过加锁实现并发安全


`Context.Value`的查找过程：

- 在当前Context查找
- 查找父Context，向上进行递归查找
- 若递归到根Context还未找到，返回nil

`Context`被取消的方式：

- **主动取消**：调用cancel函数，关闭内部通道，所有监听这个通道的子Context都会关闭
- **超时取消**：启动定时器，定时器到达指定时间后自动调用cancel函数触发取消
- **级联取消**：父Context被取消时，所有子Context会自动被取消


### Interface

Interface底层有两种数据结构：eface和iface

- eface是Interface的空实现，只包含两个指针：`_type`指向类型信息，`data`指向实际数据
- iface是带方法的Interface的实现，包含`itab`和`data`两部分，`itab`是核心，存储了**接口类型、具体类型，以及方法表**。方法表是个函数指针数组，**保存了该类型实现的所有接口方法的地址**

`any`和`interface{}`没有任何区别，any只是其的别名

### 多返回值

Go语言函数的多返回值是通过在**函数调用栈帧上预留空间并进行值复制**来实现的。函数调用时编译器会计算出函数所有返回值的总大小。在为该函数创建栈帧时，就会在**调用方（caller）的栈帧上**，为这些返回值预留出连续的内存空间

当函数要返回时，它会将返回的值**复制**到这些预留好的栈空间中。函数返回后，控制权交给调用方，**调用方可以从它自己的栈帧上获取这些返回值**

### select的实现原理

**核心原理**：case随机化+双重循环检测

定义了一个结构体`scase`表示每个case语句(包含default)，scase结构包含channel指针、操作类型等信息

**编译器的前置优化**

- 空select：直接让主协程阻塞
- 只有一个 case：直接转换为对该 channel 的普通读写操作
- 一个 case 加 default：转换为非阻塞的 channel 读写
- 复杂情况：调用**selectgo函数**

**selectgo**：Go运行时会对所有case进行**随机排序**，为了避免饥饿问题。然后执行**两轮扫描策略**，第一轮直接检查所有channel是否可读写，找到就绪的就立即执行；如果都没就绪，就让当前的主协程加入到所有channel的**发送或接收队列当中**，接着调用gopark，让主协程陷入睡眠，让出CPU。如果某个case的chan可读写了，那么操作这个chan的goroutine就会把队列里的主协程叫醒，主协程清除自己在其它队列里的分身

### Slice

**底层实现**

- 指向底层数据的指针
- `len`：切片长度
- `cap`：切片容量

**扩容机制**

- 如果新申请的容量大于旧容量的两倍，**新容量直接等于新申请的容量**

- 当切片元素小于256个时，**新切片容量直接翻倍**
- 当切片元素大于等于256个时，每次增加$(\text{oldcap} + 3 \times 256) / 4$，**直到满足新申请的容量**

**内存对齐**

- 计算出最终要扩容的容量后，Go并不会直接按这个数字分配内存
- Go会根据预设的内存块大小**进行向上取整**

**注意**

- 由于扩容会指向**新的底层数组**，扩容后对新切片的修改不会影响旧切片
- 作为函数参数传递时，在函数里面修改底层数组数据，外部能看见，其它操作则不会改变切片的结构（len，cap，array）


### 数组

编译时确定类型，**数组的长度是类型的一部分**

- 函数传递时拷贝整个数组，开销大
- 数组分配在连续内存上

### Map

`map`并不是线程安全的，如果两个协程同时写一个`map`，程序会直接 `panic`

- 底层有一个**标志位**`hashWriting`，写的时候会设置这个标志位，写完清除
  - 若另一个协程检查到这个标志位，会抛出致命错误，无法recover捕获
- 遍历是**完全随机**的
- 无法对 key 和 value 取址，因为扩容后地址会失效

**底层实现**

`map`本质上是一个**哈希表**，使用**链地址法（数组+链表）**解决哈希冲突

- `hmap`：是`map`的大脑，包括
  - `count`：成员数量
  - `B`：桶的数量（$2^B$)，**不包括溢出桶**
  - `buckets`：指向桶数组的指针
  - `extra`：溢出桶信息
- `bmap`：桶，每个桶固定存储**8个键值对**
  - `tophash`数组：存储每个key哈希值的高8位，用于快速定位key是否在桶内
  - `Key&Values`：**内存对齐，防止内存浪费**，**紧凑排列**，key放在一起，value放在一起
  - `Overflow Pointer`：指向下一个溢出桶的指针
- 溢出桶：桶内位置不够用，就会申请溢出桶
  - 和`bmap`结构一样，最后会形成**溢出桶单向链表**
  - **预分配机制**
    - 动态分配：使用`mallocgc`向系统申请内存
    - 预留池：初始化大`map`时向系统**额外申请一些内存**作为备用溢出桶

**定位机制**

- **定位桶**：使用哈希值的**最后B位（低位）**定位到具体的桶
- **定位桶内位置**：使用哈希值的**高8位（高位）**在桶内进行快速线性匹配
- **插入**时找到桶内的空插槽，存入Key和Value

**扩容机制**

根据**装载因子**决定如何进行扩容

$$\text{LocalFactor} = \frac{\text{count}}{2^B}$$

- **翻倍扩容**：装载因子超过6.5，桶快占满了，哈希碰撞严重，**溢出桶多**
  - `B`变为`B+1`，旧桶的数据被分流到两个新桶中，通过`Key`**哈希值的第B位**决定去向
    - 该位置是0：留在**原序号**的新桶中
    - 该位是1：留在**原序号+$2^B$**的新桶中
- **等量扩容**：装载因子低于6.5，使用**过多的溢出桶**，空间利用率低，导致**桶内数据稀疏**
  - 通常发生在频繁删除哈希表中的数据的场景下，因为删除操作只把数据删除，**不会回收溢出桶占用的内存**
  - 新开辟一块和旧桶一样大的空间
  - 将旧桶里的数据重新排列，紧凑放入新桶中，**消除内存碎片**

**渐进式扩容**

核心：数据搬迁被拆分到了每一次的**写和删**中

- 新开辟内存空间
- 标记旧桶：将原有的 `buckets` 挂载到 `hmap.oldbuckets` 指针上
- 初始化进度条：`hmap.nevacuate`置为0

- 当尝试修改或删除某个Key时，先定位到这个Key所在的旧桶，然后把这个旧桶及其挂载的所有数据迁移到新桶

**扩容期间的读写逻辑**

- **读操作**
  - 先去旧桶找，如果发现旧桶已经被搬迁，去新桶找
  - **读操作本身不触发搬迁**
- **写操作**
  - 先触发搬迁
  - 搬迁完成后，在新桶写数据


**删除Map里面的Key后，它的内存不会被释放，而是被标记为删除，由GC负责回收**

### 值传递

**Go里面只有值传递，没有引用传递**（小心面试官钓鱼）

即使是`map`、`chan`、`slice`，在进行传递时也只是拷贝了他们的底层结构体**（包含指向底层数据的指针）**

- 如果在函数内部修改了`slice`元素，**外部可见**
- 如果使用`append`，**外部不可见**，因为外部的`len`和`cap`变量的值没有改变

### 三色标记

Go 语言使用的是**无分代（对象没有代际之分）、不整理（回收过程中不对对象进行移动与整理）、并发（与用户代码并发执行）的三色标记清扫算法**

**GC 的根对象包括**

- 全局变量
- 每个协程的执行栈
- 寄存器

**白色**：不可达对象，需要进行GC

**灰色**：中间状态对象，它内部引用的其他对象还没被检查完

**黑色**：存活对象，已经被检查过，并且它引用的对象已经被标记成黑色或灰色

**原理**

- 首先将所有的对象放到白色集合中
- 从**根节点**开始遍历对象，遍历到的白色对象放到灰色集合中
- 遍历**灰色集合**中的对象，将它引用的对象标记成灰色，同时把**它自己标记成黑色**
- 循环上述步骤，直到**无灰色对象为止**
- 最后回收仍为白色的对象

### STW

**STW**是为了捕获即时的`GC Roots`指针，从而捕获到最后的指针状态，防止回收正在使用的内存

- 在并发标记期间，栈的状态在第一次扫栈后会一直变化，如果最后不进行STW，就会导致GC回收掉正在使用的内存

**本质**：`sysmon`让所有的处理器（P）都停止运行用户代码，进入一个**安全点**（Safe Point），确保内存状态不再发生变化

### 写屏障

**写屏障是一种 GC 机制，用于在并发标记期间监控指针引用关系的变化**

>  若在执行GC时，程序把白色对象挂到了黑色对象下面，怎么办？

写屏障就是专门解决这个问题的：当程序试图修改对象的引用关系时，写屏障会强行把被引用的对象涂成**灰色**

**GC回收流程**

- 扫描栈和堆，获取初始的`GC Roots`集合
- 进行并发三色标记
- GC结束前进行**栈重扫**
  - 在混合写屏障诞生前会产生较长的STW

#### 插入写屏障

**概念**：当一个**黑色对象**引用一个白色对象时，立刻把这个白色对象涂成**灰色**

- 在栈上不开启，因此GC结束前必须**暂停程序（STW）**重新扫描一遍栈，会造成卡顿

#### 删除写屏障

**概念**：一个**灰色对象**引用了一个白色对象，程序执行时白色对象**被取消引用**，此时立刻把白色对象涂成**灰色**

- 当**黑色对象持有白色对象，且灰色对象取消这个白色对象的引用时**，就需要删除写屏障
- 因为如果不把白色对象涂灰，由于**黑色对象不会再扫描**，这个被取消引用的白色对象就会被回收，造成程序崩溃

#### 混合写屏障

融合了**插入写屏障和删除写屏障**的优点，在并发期间同时考虑新旧引用关系的变化，保证对象可达性判断正确，但是是保守的策略，会导致内存占用较大

**核心**：

- **栈上的对象在并发扫描后全部标黑**
- 在堆上把旧引用和新引用的对象**涂灰**
- GC期间把**栈上新创建的对象涂黑**

### 内存逃逸

**基本概念**：Go编译器在**编译阶段**通过静态分析，决定一个变量应该分配在**栈**上还是**堆**上的过程

- **栈**：随函数调用创建，结束销毁，**无需GC介入**，持有空间小；Go 中每个 Goroutine 都有独立的栈，用于保存函数调用信息和局部变量，栈可以动态增长
- **堆**：堆用于存放生命周期可能超出当前函数的对象，由 Runtime 管理并通过 GC 回收，持有的内存空间大，但需要GC介入进行内存回收

**常见逃逸场景**

- **指针逃逸**：函数返回变量地址，需要进行逃逸
- **接口类型逃逸**：编译阶段类型不确定
- **变量内存太大**：栈无法承载，逃逸给内存更大的堆
- **动态长度的切片**：切片长度在编译期间不确定

**注意**

- 在实际开发时，传递指针会**增大GC压力**，因为对象逃逸到堆，增加扫描时长
- `new`出来的对象不一定在堆上，如果对象没被外部引用，**编译器会对其进行优化分配到栈上**


**典型案例**

> 一个内部函数（闭包）引用了外部函数的局部变量，且外部函数返回了，那么这个变量是被分配在堆上还是栈上呢？

分配在堆上，属于内存逃逸的典型场景。因为外部函数返回，其栈帧也会被销毁，因此外部函数的局部变量在外部函数返回后不可能存活。编译器会做分析，发现闭包函数引用了可能被销毁的局部变量，就会把这个变量放在堆上，防止出现错误

但是如果这个局部变量的生命周期没有超出栈帧，那么编译器就不会把这个局部变量放在堆上，需要根据具体场景去进行分析

**避免内存逃逸的方法**

- 函数尽量返回值而不是指针
- 避免 interface 的滥用
- 闭包里尽量不引用并修改外部局部变量
- 切片和 map 预设置合理容量，避免动态扩容


### Go Runtime

**负责四大核心工作**

- **协程调度**：GMP模型
- **垃圾回收**：三色标记、混合写屏障
- **内存管理与分配**
- **运行时检查与支撑**

#### sysmon

`System Monitor`

- 独立于GMP模型之外
- 运行在物理线程之上
- 可以看作是一个**后台监控线程**

四大基本任务

- **抢占长任务**：强制中断长时间占用CPU的协程
- **Hand Off**：当G遇到`syscall`，M会阻塞，**此时`sysmon`强行把与这个M绑定的P进行解绑**，交给其他空闲的M
- **强制GC**：系统长时间未进行GC，`sysmon`会进行强制GC
- **释放物理内存**

#### 抢占式调度

**出现的场景**

- STW
- 计算密集型无限循环任务

**协作式的抢占式调度**

Go1.14版本之前使用的调度方法

**具体流程如下**

- 后台监控线程sysmon巡检发现某个协程运行超过了10ms，把这个G的`stackguard0` 标志位设为一个特殊值
  - 这是因为Go编译器在编译阶段会在每个函数的入口处插入一段指令，**用于检查当前协程的栈空间是否足够**
  - 检查过程需要检查标志位`stackguard0`
- G发现自己的标志位`stackguard0`被设为特殊值，主动保存自己的寄存器状态，让出CPU给其它协程

**弊端**

- 若协程执行的是死循环，由于无函数调用，协程不会检查标志位也就无法退出，此时协程占用CPU资源无法释放

**基于信号的抢占式调度**

Go1.14版本及之后使用的调度方法

**具体流程如下**

- 后台监控线程sysmon巡检发现某个协程运行超过了10ms，sysmon调用系统调用，向运行该协程的线程M发送一个 **`SIGURG`** 信号
- 内核接受到信号后，暂停M的指令流，强制将 CPU 的控制权交给预先注册好的**信号处理函数（sighandler）**
- `sighandler`调用`doSigPreemt`，先检查被中断的位置是否是一个异步安全点。如果是，就通过`pushCall`修改被中断上下文的 PC（程序计数器）和 SP（栈指针），并把原本被中断的代码地址压栈，伪造出调用了`asyncPreemt`
- `asyncPreemt`函数保存寄存器，然后调用`asyncPreemt2`，这个函数通过`mcall`切换到 g0 栈，然后执行调度逻辑，将协程放回全局队列，让M运行其它的协程

#### Go的GM模型

- **G**：`goroutine`**协程**
- **M**：操作系统内核的**`thread`线程**

**运行流程**

- 维护一个全局队列，全局队列存储G
- 系统中所有的M空闲时，就去全局队列取出G执行

**系统调用（System Call）**

- 简称`syscall`，**应用程序向操作系统内核请求服务**的唯一入口
- 一次系统调用的代价非常昂贵，往往需要**几百纳秒**

**弊端**：

- 任何关于全局队列的操作都需要**加锁**，锁竞争导致严重的性能瓶颈
- 系统调用引起**线程爆炸**，易导致OOM
  - 当协程G1需要进行`syscall`时，CPU会把G1踢出CPU，并且把M1挂起（此时M1无法进行任何操作），如果此时全局队列还有很多G未被执行时，系统会创建更多的线程执行G，导致线程爆炸
- **局部性灾难**，缓存失效
  - 当G1执行`syscall`时，M1会被系统挂起进入休眠，当系统调用结束后，G1会被送入全局队列，此时可能由M2拿到G1，但是M2并没有G1中的数据，需要从内存重新加载，造成缓存失效

#### Go的GMP模型

- **G**：`goroutine`**协程**
- **M**：操作系统内核的**`thread`线程**
- **P**：**协程处理器**

![image-20251015160120180](/screenshot/backend/image-20251015160120180.png)



**GMP调度流程**

- 每个P和一个M绑定，M是真正执行`goroutine`的实体，M从**绑定的P的局部队列**获取`goroutine`来执行
- 每个P都有一个**局部队列**，局部队列保存待执行的`goroutine`，当局部队列满了之后就会把`goroutine`放到**全局队列**
- 当M绑定的P的**局部队列为空**时，M会从**全局队列**获取到本地队列来执行G；当全局队列为空时，M会从**其它P的局部队列**偷取G来执行（`Work Stealing`）

**解读**

- 可以通过设置`GOMAXPROCS`来调整**协程处理器的个数**，一般设置成程序能并行使用的CPU核数
  - 设置太大会导致GC压力增大，上下文切换变多
  - 设置太小会导致并发性能变差
- 每个 P 拥有一个 **本地队列（LRQ）**
- 所有 P 共享一个 **全局队列（GRQ）**
  - 当P的本地队列满了之后，**新创建的协程**会放进全局队列中

**设计策略**

- **复用线程**：`work stealing`机制，`hand off`机制

  - `work stealing`机制：当某一个`thread`空闲时，会去别的`Processor`的本地队列尾部**偷取一半的协程执行**
  - `hand off`机制：当某一个`thread`进行`syscall`**遇到阻塞时**，会唤醒一个`thread`，将**被阻塞的`thread`的`Processor`的本地队列**交给被唤醒的`thread`
    - 当某一个`thread`要执行`syscall`之前，调用`entersyscall`，**主动释放自己持有的 P**
    - 后台监控线程`sysmon`监测到其**遇到阻塞时**，会调用`handoffp`
    - `handoffp`检查 P 的本地队列，如果有未执行的 G，就把 P 交给一个空闲的 M，如果没有空闲 M，就创建新的 M 来接管这个 P，继续执行队列中的 G
    - 原 M 在系统调用返回后，尝试重新获取一个 P。如果拿不到，就把当前 G 放入全局队列，自己休眠等待

  ![image-20251015161152465](/screenshot/backend/image-20251015161152465.png)

  ![image-20251015161111010](/screenshot/backend/image-20251015161111010.png)

- **利用并行**：通过`GOMAXPROCS`限定P的个数，一般约定为**CPU核数/2**

- **抢占**：当`thread`和某个`goroutine`绑定，且当前`thread`被阻塞，**此时只允许`thread`等待一定时间**，超过这个时间`thread`就会**分配给其它在等待的`goroutine`**

![image-20251015165748812](/screenshot/backend/image-20251015165748812.png)

![image-20251015165732289](/screenshot/backend/image-20251015165732289.png)

- **全局G队列**：拥有锁的机制
  - 当`thread`空闲且其它`thread`也没有待处理的协程时，`thread`就会去全局队列获取协程
  - **全局队列（GRQ）**需要加锁访问，频繁竞争会影响性能。因此Go优先通过P的**本地队列（LRQ）**和`Work Stealing`实现无锁调度，仅在`LRQ`不足时使用 `GRQ`

> 为什么每个P要绑定一个局部队列，而不是直接使用全局队列？

**减小锁竞争，实现无锁化调度**，因为每个M从局部队列获取G的过程是无锁的，极其迅速的，如果使用全局队列，就会加剧锁竞争，降低工作效率

> 为什么要有 P ？

- 全局锁竞争激烈，减少全局锁竞争
- 提高调度效率
- 减少内存分配锁竞争：mcache是和P绑定的。如果 M 直接执行 G，每个 M 都要维护一份内存缓存，成本极高且难以管理

> P 的数量跟 CPU 数量的关系？

默认情况下，P 的数量 = 逻辑 CPU 核心数（由 GOMAXPROCS 决定）



**Netpoller**：Go runtime 内部的网络轮询器，实现网络IO多路复用

- 协程发生网络IO阻塞时，Runtime将其挂起，进入等待状态，并将对应的 fd 注册到操作系统的监听队列
- 某个 fd 就绪后，Netpoller将其唤醒，并调度进入可运行队列

**阻塞的不同情况**

- 通道和锁：阻塞的是协程。G 被包装成 sudog 挂到等待队列，调用 gopark 让出 CPU。M 和 P 不受影响，继续执行其他 G
- 网络IO：当 G 遇到这种情况时，不会阻塞 M，而是将 G 挂到 pollDesc 等待结构上，然后调用 gopark 让 G 睡眠。P 立刻被释放，M 执行其它G
- 阻塞式系统调用：上面说了流程
- time.Sleep：阻塞 G，由 Timer 管理，到点唤醒

**M寻找可运行G的过程**

- 优先检查本地队列（无锁）
- 然后检查全局队列（有锁）
- 检查网络轮询器，看看有没有因为网络IO就绪的G
- 执行Work-Stealing，随机找一个P，从它的队列偷一半的G过来


**m0和p0**

- m0：go程序启动后创建的第一个操作系统线程，**有专门的全局变量存储**，在程序的整个生命周期都存在，负责执行程序初始化工作，如垃圾回收器设置、内存管理初始化等
- g0：是一个特殊的协程，**调度协程**，每个M都有自己的g0，**不执行用户代码**，专门执行**调度逻辑**，包括goroutine的创建、销毁、调度决策等
  - 正常情况下M会在用户协程上运行代码，当发生**调度事件**时，会切换到g0执行调度逻辑，调度完成后再切换回用户协程


### 内存管理

使用了Google的**TCMalloc算法**的改进版本，核心是**分级分配和本地缓存**


**分配器架构**

- `mcache`：线程缓存，每个p都有独立的mcache，避免锁竞争
- `mcentral`：中央缓存，按对象大小分类管理
- `mheap`：页堆，向操作系统申请大块内存


**对象分类分配**

- 微小对象（小于16字节）：在mcache的tiny分配器中进行分配，多个微小对象可以共享一个内存块，前提是**不含指针**，否则 GC 无法正常标记和清除。含指针的需要走正常的 size class 路径
- 小对象（16字节-32kb）：通过size class机制，预定义了**67**种大小规格，优先从p的mcache对应的mspan中分配，如果mcache没有内存，则向mcentral申请，如果mcentral没有内存，则向mheap申请，如果mheap没有内存，则向操作系统申请内存
- 大对象（大于32kb）：直接从mheap分配，跨越多个页面

**mspan**

Go 内存管理的基本单位，是一段连续的页，会被切分成固定大小的槽位，槽位大小由 size class 决定

- `mcache`持有从`mcentral`申请的`mspan`，用完了就会向`mcentral`申请新的
- `mcentral`按规格管理`mspan`的链表，负责把有空间的`mspan`交给`mcache`
- 当`mcentral`没有可用的`mspan`时，它会向`mheap`申请页，由`mheap`切分出新的`mspan`下发


**内存泄漏的情况**

- 协程泄露：协程完成任务后没有退出
- 通道泄露：生产者结束发送任务但没有关闭通道，消费者那边会一直等待
- slice引用大数组：slice引用一个大数组的小部分时，大数组无法被 GC 回收
- map元素过多：map使用标记删除，map曾经很大但现在元素很少，内存占用也会很大
- 定时器未停止



### 设计模式

#### 策略模式

抽象化成一个统一接口，然后让每个类实现这个接口，最后让调度员切换策略

```go
type Strategy interface {
  Do() string
}

type Subway struct {}
func(s *Subway) Do() string {
  return "坐地铁"
}


type Taxi struct {}
func(t *Taxi) Do() string {
  return "打车"
}

type Bike struct{}
func(b *Bike) Do() string {
  return "骑单车"
}

type Commuter struct {
  str Strategy
}

func (c *Commuter) SetStrategy(s Strategy){
  c.str = s
}
func (c *Commuter) Way() string {
  return c.str.Do()
}

func main() {
  c := &Commuter{str: Subway{}}
  fmt.Println(c.Way())

  // 切换策略
  c.SetStrategy(Taxi{})
  fmt.Println(c.Way())
}

```


#### 单例模式

保证全局只有一个实例，并提供一个访问点，go 里面用`sync.Once`

```go
var (
  instance *DB
  once sync.Once
)

func GetInstance() *DB {
    once.Do(func() {
        instance = &DB{ /* 初始化，可能耗时 */ }
    })
    return instance
}
```


#### 装饰器模式

接收原函数，在调用原函数的前后加入新逻辑，返回这个新函数

```go
func WithTiming(f func()) func() {
    return func() {
        start := time.Now()
        f()
        fmt.Println(time.Since(start))
    }
}
```
**对象装饰器模式**，装饰器和原对象实现同一个接口，装饰器内部持有原对象，使用时加入自定义逻辑并调用原对象方法

```go
// 1. 统一接口
type Doer interface {
    Do() string
}

// 2. 原对象
type Real struct{}
func (r *Real) Do() string { return "干活" }

// 3. 装饰器：实现同一接口 + 持有原对象
type LogDecorator struct {
    inner Doer          // 持有被装饰对象
}
func (d *LogDecorator) Do() string {
    fmt.Println("开始")       // 前半
    result := d.inner.Do()   // 调原对象（或下一层装饰器）
    fmt.Println("结束")       // 后半
    return result
}

// 使用
var d Doer = &LogDecorator{inner: &Real{}}
d.Do()
```


#### 适配器模式

通过加一层适配器（中间层），让第三方方法的方法和业务代码的接口匹配

```go
// 业务代码
type Store interface {
    Save(k, v string) error
}
type Adapter struct {
    client *ThirdPartyClient   // 手里拿着那个"口对不上"的东西
}

func (a *Adapter) Save(k, v string) error {
    return a.client.PutData(k, v)   // 把 Save 翻译成 PutData
}
```

#### 责任链模式

将多个处理器串成一条链，请求从链头出去，每个处理器进行判断，能处理就进行处理，否则传给下一个，直到有人处理或链条走完

```go
type Handler interface {
  SetNext(Handler)
  Handle(days int) string
}

type BaseHandler struct {
  next Handler
}

func (b *BaseHandler) SetNext(h Handler) { b.next = h }
func (b *BaseHandler) PassToNext(days int) string {
    if b.next != nil {
        return b.next.Handle(days)   // 传给下一个
    }
    return "无人能处理"
}


// 组长：<=1 天能批
type TeamLead struct{ BaseHandler }
func (t *TeamLead) Handle(days int) string {
    if days <= 1 {
        return "组长批准"
    }
    return t.PassToNext(days)   // 批不了，往下传
}

// 经理：<=3 天能批
type Manager struct{ BaseHandler }
func (m *Manager) Handle(days int) string {
    if days <= 3 {
        return "经理批准"
    }
    return m.PassToNext(days)
}

// 总监：<=7 天能批
type Director struct{ BaseHandler }
func (d *Director) Handle(days int) string {
    if days <= 7 {
        return "总监批准"
    }
    return d.PassToNext(days)
}

lead, mgr, dir := &TeamLead{}, &Manager{}, &Director{}
lead.SetNext(mgr)   // 组长 -> 经理
mgr.SetNext(dir)    // 经理 -> 总监

lead.Handle(1)   // 组长批准
lead.Handle(3)   // 经理批准
lead.Handle(7)   // 总监批准
lead.Handle(30)  // 无人能处理

```


#### 工厂模式

将创建对象这件事从使用方抽离出来，交给专门的工厂负责，使用方不关心对象怎么 new 出来，只说我要什么

**简单工厂**

```go
type Pay interface {
    Pay(amount int) string
}

type Alipay struct{}
func (a *Alipay) Pay(n int) string { return fmt.Sprintf("支付宝支付 %d", n) }

type Wechat struct{}
func (w *Wechat) Pay(n int) string { return fmt.Sprintf("微信支付 %d", n) }

// 简单工厂
func NewPay(kind string) (Pay, error) {
    switch kind {
    case "alipay":
        return &Alipay{}, nil
    case "wechat":
        return &Wechat{}, nil
    default:
        return nil, fmt.Errorf("未知支付方式: %s", kind)
    }
}

// 使用方只依赖 Pay 接口
p, _ := NewPay("alipay")
p.Pay(100)
```

**工厂方法**：每种产品配备一个专属工厂

```go
type Pay interface { Pay(int) string }

type PayFactor interface {
  Create() Pay
}

// 1
type Alipay struct{}
func (a *Alipay) Pay(n int) string { return fmt.Sprintf("支付宝 %d", n) }

type AlipayFactory struct{}
func (AlipayFactory) Create() Pay { return &Alipay{} }

// 2
type Wechat struct{}
func (w *Wechat) Pay(int) string {
  return fmt.Sprintf("微信 %d", n)
}
type WechatFactory struct{}
func (WechatFactory) Create() Pay { return &Wechat{} }

// 使用
var f PayFactory = AlipayFactor{}
p := f.create()
p.Pay(100)
```


### 微服务治理


#### 限流

当请求量超过系统的处理上限时，拒绝多余请求，保证系统稳定运行

**限流算法**

- 固定窗口：维护计数器，记录这个窗口接受请求的次数。次数少于限流阈值，允许访问；次数大于限流阈值，拒绝访问；时间窗口过去之后，计数器清零
  - 会有**临界值问题**，在窗口的边界请求容易超过阈值而不被限流
- 滑动窗口算法：将窗口划分为小周期，每过一个小周期，窗口就会向右滑动一格
- 漏桶算法：请求先进入固定容量桶中，后台以绝对恒定的速率流出处理，桶满则溢出拒绝
- 令牌桶：系统以恒定速率往桶里放令牌，请求拿到令牌才放行，否则拒绝

#### 熔断

当调用下游微服务或者组件**响应极慢或者持续报错**时，主动断开下游请求，直接快速返回失败，防止自身的 Goroutine 和连接池被耗尽

#### 降级

弃车保帅，主动关闭或者简化非核心功能，把有限的CPU、数据库连接、带宽等集中留给核心交易链路