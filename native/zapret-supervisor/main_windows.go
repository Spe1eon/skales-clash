// SPDX-License-Identifier: GPL-3.0-or-later

// Keep the upstream Windows worker inside a job that closes with Skales Clash.
package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var profilePattern = regexp.MustCompile(`^general( \([A-Z0-9 ]+\))?\.bat$`)
var isProcessInJob = windows.NewLazySystemDLL("kernel32.dll").NewProc("IsProcessInJob")

func main() {
	if len(os.Args) != 2 || !profilePattern.MatchString(os.Args[1]) {
		fmt.Fprintln(os.Stderr, "Expected the filename of a bundled Flowseal profile.")
		os.Exit(2)
	}
	if err := run(os.Args[1]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(profile string) error {
	if _, err := os.Stat(profile); err != nil {
		return err
	}
	if running, err := workerRunning(0); err != nil {
		return err
	} else if running {
		return errors.New("Another Zapret (winws or winws2) is already running. Stop it first.")
	}
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return fmt.Errorf("create Zapret job: %w", err)
	}
	defer windows.CloseHandle(job)
	var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if _, err := windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits))); err != nil {
		return fmt.Errorf("set Zapret job limits: %w", err)
	}
	child, err := spawnProfile(profile, job)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(child)
	parentClosed := make(chan struct{})
	go func() {
		_, _ = io.Copy(io.Discard, os.Stdin)
		close(parentClosed)
	}()
	deadline := time.Now().Add(8 * time.Second)
	ready := false
	tick := time.NewTicker(150 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-parentClosed:
			return nil
		case <-tick.C:
			state, err := windows.WaitForSingleObject(child, 0)
			if err != nil {
				return err
			}
			if state == windows.WAIT_OBJECT_0 {
				var code uint32
				if err := windows.GetExitCodeProcess(child, &code); err != nil {
					return err
				}
				return fmt.Errorf("Flowseal profile exited (code %d). See zapret.log for its output.", code)
			}
			if !ready {
				if found, err := workerRunning(job); err != nil {
					return err
				} else if found {
					fmt.Println("SKALES_ZAPRET_READY")
					ready = true
				} else if time.Now().After(deadline) {
					return errors.New("Flowseal did not start winws2 in time.")
				}
			}
		}
	}
}

func spawnProfile(profile string, job windows.Handle) (windows.Handle, error) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return 0, err
	}
	cmd := filepath.Join(system, "cmd.exe")
	program, err := windows.UTF16PtrFromString(cmd)
	if err != nil {
		return 0, err
	}
	// No shell metacharacters can come from the selected profile name.
	command, err := windows.UTF16PtrFromString(`"` + cmd + `" /d /s /c ""` + profile + `""`)
	if err != nil {
		return 0, err
	}
	input, err := os.Open(os.DevNull)
	if err != nil {
		return 0, err
	}
	defer input.Close()
	stdin, stdout, stderr := windows.Handle(input.Fd()), windows.Handle(os.Stdout.Fd()), windows.Handle(os.Stderr.Fd())
	for _, handle := range []windows.Handle{stdin, stdout, stderr} {
		if err := windows.SetHandleInformation(handle, windows.HANDLE_FLAG_INHERIT, windows.HANDLE_FLAG_INHERIT); err != nil {
			return 0, err
		}
	}
	startup := windows.StartupInfo{
		Flags: windows.STARTF_USESTDHANDLES, StdInput: stdin, StdOutput: stdout, StdErr: stderr,
	}
	startup.Cb = uint32(unsafe.Sizeof(startup))
	var child windows.ProcessInformation
	if err := windows.CreateProcess(program, command, nil, nil, true,
		windows.CREATE_NO_WINDOW|windows.CREATE_SUSPENDED, nil, nil, &startup, &child); err != nil {
		return 0, fmt.Errorf("start Flowseal profile: %w", err)
	}
	defer windows.CloseHandle(child.Thread)
	if err := windows.AssignProcessToJobObject(job, child.Process); err != nil {
		_ = windows.TerminateProcess(child.Process, 1)
		windows.CloseHandle(child.Process)
		return 0, fmt.Errorf("attach Flowseal profile to its job: %w", err)
	}
	if _, err := windows.ResumeThread(child.Thread); err != nil {
		_ = windows.TerminateProcess(child.Process, 1)
		windows.CloseHandle(child.Process)
		return 0, err
	}
	return child.Process, nil
}

func workerRunning(job windows.Handle) (bool, error) {
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return false, err
	}
	defer windows.CloseHandle(snapshot)
	entry := windows.ProcessEntry32{}
	entry.Size = uint32(unsafe.Sizeof(entry))
	for err = windows.Process32First(snapshot, &entry); err == nil; err = windows.Process32Next(snapshot, &entry) {
		name := strings.ToLower(windows.UTF16ToString(entry.ExeFile[:]))
		if name != "winws2.exe" && name != "winws.exe" {
			continue
		}
		if job == 0 {
			return true, nil
		}
		process, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, entry.ProcessID)
		if err != nil {
			continue
		}
		var member int32
		ok, _, _ := isProcessInJob.Call(uintptr(process), uintptr(job), uintptr(unsafe.Pointer(&member)))
		windows.CloseHandle(process)
		if ok != 0 && member != 0 {
			return true, nil
		}
	}
	if !errors.Is(err, windows.ERROR_NO_MORE_FILES) {
		return false, err
	}
	return false, nil
}
